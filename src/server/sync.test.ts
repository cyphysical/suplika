import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { AccessDeniedError, NotFoundError, type Appeal, type AppealQuery } from '../docnet/index.js'
import type { AppealRecord, FileInfo, PendingFile, Position } from './store.js'
import { sync, syncAppeals, type Source, type SyncOptions, type SyncStore } from './sync.js'
import { alreadyRunning, errorMessage, SyncService } from './syncService.js'

const now = new Date('2026-12-24T12:00:00Z')
const day = 24 * 60 * 60 * 1000
const ago = (ms: number) => new Date(now.getTime() - ms)

const content = (id: number) => Buffer.from(`%PDF scan of ${id}`)
const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex')

function docnetAppeal(id: number, modifiedAt: Date, withFile = true): Appeal {
  const c = content(id)
  return {
    id,
    regNumber: `${id}/26`,
    regDate: undefined,
    state: 'ONCONSIDERATION',
    modifiedAt,
    file: withFile
      ? { origName: 'x.pdf', contentType: 'application/pdf', size: c.length, md5: md5(c), revision: 1, store: '', relPath: '', fName: '', v: 1 }
      : undefined,
  }
}

/** A DocNet stand-in that filters and orders its appeals as DocNet does. */
class FakeSource implements Source {
  appeals: Appeal[] = []
  queries: AppealQuery[] = []
  missing = new Set<number>()
  downloads: number[] = []
  failListAfter = Infinity
  failDownloadWith: Error | undefined

  async listAppeals(q: AppealQuery): Promise<Appeal[]> {
    if (this.queries.length >= this.failListAfter) {
      throw new Error('DocNet unreachable')
    }

    this.queries.push(q)
    const t = (a: Appeal) => a.modifiedAt.getTime()
    return this.appeals
      .filter((a) => q.modifiedAt === undefined || t(a) === q.modifiedAt.getTime())
      .filter((a) => q.modifiedAfter === undefined || t(a) > q.modifiedAfter.getTime())
      .filter((a) => q.afterId === undefined || a.id > q.afterId)
      .sort((a, b) => t(a) - t(b) || a.id - b.id)
      .slice(0, q.limit)
  }

  async appealDocument(id: number): Promise<ReadableStream<Uint8Array>> {
    this.downloads.push(id)
    if (this.failDownloadWith) throw this.failDownloadWith
    if (this.missing.has(id)) throw new NotFoundError(404, 'Not Found')
    return new Response(content(id)).body!
  }
}

/** The store's behaviour, in memory. */
class FakeStore implements SyncStore {
  appeals = new Map<number, AppealRecord>()
  files = new Map<string, Buffer>()
  pages = 0

  async position(): Promise<Position | undefined> {
    let best: Position | undefined
    for (const a of this.appeals.values()) {
      const t = a.modifiedAt.getTime()
      if (!best || t > best.modifiedAt.getTime() || (t === best.modifiedAt.getTime() && a.docnetId > best.docnetId)) {
        best = { modifiedAt: a.modifiedAt, docnetId: a.docnetId }
      }
    }
    return best
  }

  async saveAppeals(appeals: AppealRecord[]): Promise<void> {
    this.pages++
    for (const a of appeals) this.appeals.set(a.docnetId, a)
  }

  async pendingFiles(limit: number, exclude: ReadonlySet<string>): Promise<PendingFile[]> {
    return [...this.appeals.values()]
      .filter((a) => a.file && !this.files.has(a.file.md5) && !exclude.has(a.file.md5))
      .sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime())
      .slice(0, limit)
      .map((a) => ({ appealId: `uuid-${a.docnetId}`, docnetId: a.docnetId, file: a.file! }))
  }

  async storeFile(info: FileInfo, c: Buffer): Promise<void> {
    if (!this.files.has(info.md5)) this.files.set(info.md5, c)
  }
}

function options(o: Partial<SyncOptions> = {}): SyncOptions {
  return { pageSize: 100, lookbackMs: 30 * day, overlapMs: 0, log: () => {}, now: () => now, ...o }
}

describe('incremental metadata sync', () => {
  it('backfill: stores the appeals of the last month into an empty store, and no older one', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(40 * day)), docnetAppeal(2, ago(10 * day)), docnetAppeal(3, ago(1 * day))]
    const st = new FakeStore()

    await syncAppeals(src, st, options())

    expect([...st.appeals.keys()].sort()).toEqual([2, 3])
  })

  it('look-back configured: stores only the last 7 days', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(10 * day)), docnetAppeal(2, ago(3 * day))]
    const st = new FakeStore()

    await syncAppeals(src, st, options({ lookbackMs: 7 * day }))

    expect([...st.appeals.keys()]).toEqual([2])
  })

  it('nothing changed: adds nothing and changes nothing', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(2 * day)), docnetAppeal(2, ago(1 * day))]
    const st = new FakeStore()
    await syncAppeals(src, st, options())
    const before = structuredClone([...st.appeals.entries()])

    await syncAppeals(src, st, options())

    expect([...st.appeals.entries()]).toEqual(before)
  })

  it('sync stopped part-way: the next one starts after the last appeal it saved', async () => {
    const src = new FakeSource()
    // 250 appeals one second apart: pages of 100 end at the 100th and the 200th.
    src.appeals = Array.from({ length: 250 }, (_, i) => docnetAppeal(i + 1, new Date(ago(day).getTime() + i * 1000)))
    const st = new FakeStore()
    // The first sync lists: at the start time, after it (page 1), at page 1's end, after it (page 2), then fails.
    src.failListAfter = 4

    await expect(syncAppeals(src, st, options())).rejects.toThrow('DocNet unreachable')
    expect(st.appeals.size).toBe(200)

    src.failListAfter = Infinity
    src.queries = []
    await syncAppeals(src, st, options())

    expect(src.queries[0]).toMatchObject({ modifiedAt: src.appeals[199]!.modifiedAt, afterId: 200 })
    expect(st.appeals.size).toBe(250)
  })

  it('later sync after a long pause: saves everything since the newest stored appeal, regardless of the look-back', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(90 * day))]
    const st = new FakeStore()
    await syncAppeals(src, st, options({ lookbackMs: 100 * day }))

    src.appeals.push(docnetAppeal(2, ago(60 * day)), docnetAppeal(3, ago(1 * day)))
    await syncAppeals(src, st, options())

    expect([...st.appeals.keys()].sort()).toEqual([1, 2, 3])
  })
})

describe('appeals sharing a modification time', () => {
  it('saves all 250 sharing one time with pages of 100, and moves on to later appeals', async () => {
    const src = new FakeSource()
    const t = ago(day)
    src.appeals = Array.from({ length: 250 }, (_, i) => docnetAppeal(i + 1, t))
    src.appeals.push(docnetAppeal(1000, ago(day / 2)))
    const st = new FakeStore()

    await syncAppeals(src, st, options())

    expect(st.appeals.size).toBe(251)
    expect(src.queries.length).toBeLessThan(10)
  })
})

describe('overlap with the previous run', () => {
  it('late commit: stores an appeal committed with an earlier time after the previous run', async () => {
    const src = new FakeSource()
    const t = ago(day)
    src.appeals = [docnetAppeal(2, t)]
    const st = new FakeStore()
    await syncAppeals(src, st, options({ overlapMs: 5 * 60 * 1000 }))

    src.appeals.push(docnetAppeal(1, new Date(t.getTime() - 1000)))
    await syncAppeals(src, st, options({ overlapMs: 5 * 60 * 1000 }))

    expect(st.appeals.has(1)).toBe(true)
  })
})

describe('file sync', () => {
  it('stores a pending scan under its MD5', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(day))]
    const st = new FakeStore()

    const counts = await sync(src, st, options())

    expect(counts).toEqual({ appealsSaved: 1, filesStored: 1, filesFailed: 0 })
    expect(st.files.get(md5(content(1)))?.equals(content(1))).toBe(true)
    expect(await st.pendingFiles(10, new Set())).toEqual([])
  })

  it('logs a missing file, leaves it pending and stores the next one', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(2 * day)), docnetAppeal(2, ago(day))]
    src.missing.add(2)
    const st = new FakeStore()
    const log = vi.fn()

    const counts = await sync(src, st, options({ log }))

    expect(counts).toMatchObject({ filesStored: 1, filesFailed: 1 })
    expect(st.files.has(md5(content(1)))).toBe(true)
    expect((await st.pendingFiles(10, new Set())).map((p) => p.docnetId)).toEqual([2])
    expect(log).toHaveBeenCalledWith(expect.stringContaining('uuid-2'))
  })

  it('requests a missing file once per sync', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(day))]
    src.missing.add(1)
    const st = new FakeStore()

    await sync(src, st, options({ pageSize: 1 }))

    expect(src.downloads).toEqual([1])
  })

  it('logs a file that does not match its metadata', async () => {
    const src = new FakeSource()
    const a = docnetAppeal(1, ago(day))
    a.file!.md5 = '0'.repeat(32)
    src.appeals = [a]
    const st = new FakeStore()

    const counts = await sync(src, st, options())

    expect(counts).toMatchObject({ filesStored: 0, filesFailed: 1 })
    expect(st.files.size).toBe(0)
  })

  it('ends the sync on access denied', async () => {
    const src = new FakeSource()
    src.appeals = [docnetAppeal(1, ago(day))]
    src.failDownloadWith = new AccessDeniedError(403, '<<<Access deny>>>')

    await expect(sync(src, new FakeStore(), options())).rejects.toBeInstanceOf(AccessDeniedError)
  })
})

describe('sync service', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0))

  it('refuses a second start while a sync runs, and changes nothing', async () => {
    let finish!: () => void
    const run = vi.fn(() => new Promise<{ appealsSaved: number; filesStored: number; filesFailed: number }>((resolve) => {
      finish = () => resolve({ appealsSaved: 3, filesStored: 2, filesFailed: 0 })
    }))
    const service = new SyncService(run, () => {})

    expect(service.start().running).toBe(true)
    expect(() => service.start()).toThrow(alreadyRunning)
    expect(run).toHaveBeenCalledOnce()

    finish()
    await tick()
    expect(service.status()).toMatchObject({ running: false, last: { ok: true, appealsSaved: 3, filesStored: 2 } })
  })

  it('reports an aborted sync as failed', async () => {
    const run = (signal: AbortSignal) =>
      new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    const service = new SyncService(run, () => {})

    service.start()
    await service.stop()

    expect(service.status()).toMatchObject({ running: false, last: { ok: false, error: 'сервер зупиняється' } })
  })

  it('reports a failed sync with its error', async () => {
    const service = new SyncService(async () => {
      throw new AccessDeniedError(403, '<<<Access deny>>>')
    }, () => {})

    service.start()
    await tick()

    expect(service.status().last).toMatchObject({ ok: false, error: expect.stringContaining('Access deny') })
  })
})

describe('error messages', () => {
  it('include the causes', () => {
    const err = new TypeError('fetch failed', { cause: new Error('Connect Timeout Error') })
    expect(errorMessage(err)).toBe('fetch failed: Connect Timeout Error')
  })
})
