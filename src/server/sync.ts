import {
  IntegrityError,
  NotFoundError,
  verifyFile,
  type Appeal as DocnetAppeal,
  type AppealQuery,
} from '../docnet/index.js'
import type { AppealRecord, FileInfo, PendingFile, Position } from './store.js'

/** What the sync reads from DocNet. The DocNet client satisfies it; tests use a fake. */
export interface Source {
  listAppeals(q: AppealQuery, signal?: AbortSignal): Promise<DocnetAppeal[]>
  appealDocument(appealId: number, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>>
}

/** What the sync writes to the store. The Store satisfies it; tests use a fake. */
export interface SyncStore {
  position(): Promise<Position | undefined>
  saveAppeals(appeals: AppealRecord[]): Promise<void>
  pendingFiles(limit: number, exclude: ReadonlySet<string>): Promise<PendingFile[]>
  storeFile(info: FileInfo, content: Buffer): Promise<void>
}

/** Options for one sync. All are required; the server's entry point sets the defaults. */
export interface SyncOptions {
  /** Appeals or files asked for at a time. */
  pageSize: number
  /** How far back the first sync, into an empty store, starts. */
  lookbackMs: number
  /** How far before the newest stored appeal a later sync starts re-reading. */
  overlapMs: number
  /** Where failed files are reported. */
  log: (message: string) => void
  /** Stops the sync. */
  signal?: AbortSignal
  /** The current time; a parameter so tests can fix it. */
  now: () => Date
}

/** What a sync did. */
export interface SyncCounts {
  appealsSaved: number
  filesStored: number
  filesFailed: number
}

/** Syncs appeals and then their files, and returns the counts. It stops at the first error that is not a file's. */
export async function sync(src: Source, st: SyncStore, o: SyncOptions): Promise<SyncCounts> {
  validate(o)
  const appealsSaved = await syncAppeals(src, st, o)
  const { filesStored, filesFailed } = await syncFiles(src, st, o)

  return { appealsSaved, filesStored, filesFailed }
}

function validate(o: SyncOptions): void {
  if (!Number.isInteger(o.pageSize) || o.pageSize < 1) {
    throw new Error(`sync: pageSize must be at least 1, got ${o.pageSize}`)
  }

  if (!(o.lookbackMs > 0)) {
    throw new Error(`sync: lookbackMs must be positive, got ${o.lookbackMs}`)
  }

  if (!(o.overlapMs >= 0)) {
    throw new Error(`sync: overlapMs must not be negative, got ${o.overlapMs}`)
  }
}

/**
 * Saves every appeal modified after the newest stored one less the overlap, or within the look-back for an empty
 * store, in order of modification time and then ID, a page per transaction. Returns how many it saved, re-reads
 * included.
 *
 * The walk alternates between draining the appeals at the position's time by ID and moving on to later times, so
 * appeals sharing a modification time are neither skipped nor repeated, however many there are. DocNet's conditions
 * are always ANDed, which rules out a single "(time > T) or (time = T and ID > N)" query.
 */
export async function syncAppeals(src: Source, st: SyncStore, o: SyncOptions): Promise<number> {
  validate(o)
  const stored = await st.position()
  // Every appeal at the starting time is read, so the ID starts over, except when continuing exactly from the newest
  // stored appeal.
  let pos: Position =
    stored === undefined
      ? { modifiedAt: new Date(o.now().getTime() - o.lookbackMs), docnetId: 0 }
      : o.overlapMs > 0
        ? { modifiedAt: new Date(stored.modifiedAt.getTime() - o.overlapMs), docnetId: 0 }
        : stored

  let saved = 0
  const save = async (page: DocnetAppeal[]) => {
    if (page.length === 0) {
      return
    }

    await st.saveAppeals(page.map(appealRecord))
    const last = page.at(-1)!
    pos = { modifiedAt: last.modifiedAt, docnetId: last.id }
    saved += page.length
  }

  for (;;) {
    o.signal?.throwIfAborted()
    const atTime = await src.listAppeals(
      { limit: o.pageSize, order: 'oldestFirst', modifiedAt: pos.modifiedAt, afterId: pos.docnetId },
      o.signal,
    )
    await save(atTime)
    if (atTime.length === o.pageSize) {
      continue // more may share this time
    }

    o.signal?.throwIfAborted()
    const later = await src.listAppeals(
      { limit: o.pageSize, order: 'oldestFirst', modifiedAfter: pos.modifiedAt },
      o.signal,
    )
    await save(later)
    if (later.length < o.pageSize) {
      return saved
    }
  }
}

/**
 * Downloads the main document of each pending appeal, most recently modified first, checks it against its recorded
 * size and MD5, and stores it. A file DocNet does not have, or that does not match, is logged and left pending for
 * the next sync, and the sync goes on; each file is tried once per sync. Any other error stops it.
 */
export async function syncFiles(
  src: Source,
  st: SyncStore,
  o: SyncOptions,
): Promise<{ filesStored: number; filesFailed: number }> {
  validate(o)
  const tried = new Set<string>()
  let filesStored = 0
  let filesFailed = 0

  for (;;) {
    o.signal?.throwIfAborted()
    const pending = await st.pendingFiles(o.pageSize, tried)
    if (pending.length === 0) {
      return { filesStored, filesFailed }
    }

    for (const p of pending) {
      o.signal?.throwIfAborted()
      tried.add(p.file.md5)
      try {
        const body = await src.appealDocument(p.docnetId, o.signal)
        const content = Buffer.from(await new Response(body).arrayBuffer())
        verifyFile(content, p.file)
        await st.storeFile(p.file, content)
        filesStored++
      } catch (err) {
        if (!(err instanceof NotFoundError || err instanceof IntegrityError)) {
          throw err
        }

        filesFailed++
        o.log(`sync: file of appeal ${p.appealId} not stored, will retry on the next sync: ${err.message}`)
      }
    }
  }
}

function appealRecord(a: DocnetAppeal): AppealRecord {
  return {
    docnetId: a.id,
    regNumber: a.regNumber === '' ? null : a.regNumber,
    regDate: a.regDate ?? null,
    state: a.state,
    modifiedAt: a.modifiedAt,
    file:
      a.file === undefined
        ? null
        : { contentType: a.file.contentType, size: a.file.size, md5: a.file.md5, revision: a.file.revision },
  }
}
