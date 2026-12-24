import type {
  Citizen as DocnetCitizen,
  Appeal as DocnetAppeal,
  AppealQuery,
  Executor as DocnetExecutor,
} from '../docnet/index.js'
import {
  periods,
  type ImportApi,
  type ImportStatus,
  type ListedAppeal,
  type Period,
} from '../shared/ImportController.js'
import type { AppealRecord, CitizenRecord, ExecutorRecord, StoredAppeal } from './store.js'

/** What listing reads from DocNet. The DocNet client satisfies it; tests use a fake. */
export interface Source {
  listAppeals(q: AppealQuery, signal?: AbortSignal): Promise<DocnetAppeal[]>
  citizensByIds(ids: number[], signal?: AbortSignal): Promise<DocnetCitizen[]>
  executorsByIds(ids: number[], signal?: AbortSignal): Promise<DocnetExecutor[]>
}

/** What the import reads from and writes to the store. The Store satisfies it; tests use a fake. */
export interface ImportStore {
  appealsByDocnetIds(ids: number[]): Promise<StoredAppeal[]>
  saveAppeals(appeals: AppealRecord[]): Promise<void>
  saveCitizens(citizens: CitizenRecord[]): Promise<void>
  saveExecutors(executors: ExecutorRecord[]): Promise<void>
  executorDocnetId(executorId: string): Promise<number | undefined>
}

/** The message an import fails with when it selects an appeal the latest listing does not hold. */
export const staleListing = 'Список застарів, отримайте його з DocNet знову'

const day = 24 * 60 * 60 * 1000

/**
 * Reads every appeal modified at or after since, oldest first, asking DocNet for pageSize appeals at a time.
 *
 * The walk alternates between draining the appeals at the current time by ID and moving on to later times, so
 * appeals sharing a modification time are neither skipped nor repeated, however many there are. DocNet's conditions
 * are always ANDed, which rules out a single "(time > T) or (time = T and ID > N)" query.
 */
export async function walkAppeals(
  src: Source,
  since: Date,
  pageSize: number,
  signal?: AbortSignal,
): Promise<DocnetAppeal[]> {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new Error(`import: pageSize must be at least 1, got ${pageSize}`)
  }

  const all: DocnetAppeal[] = []
  let pos = { modifiedAt: since, id: 0 }
  const take = (page: DocnetAppeal[]) => {
    all.push(...page)
    const last = page.at(-1)
    if (last) pos = { modifiedAt: last.modifiedAt, id: last.id }
  }

  for (;;) {
    signal?.throwIfAborted()
    const atTime = await src.listAppeals(
      { limit: pageSize, order: 'oldestFirst', modifiedAt: pos.modifiedAt, afterId: pos.id },
      signal,
    )
    take(atTime)
    if (atTime.length === pageSize) {
      continue // more may share this time
    }

    signal?.throwIfAborted()
    const later = await src.listAppeals(
      { limit: pageSize, order: 'oldestFirst', modifiedAfter: pos.modifiedAt },
      signal,
    )
    take(later)
    if (later.length < pageSize) {
      return all
    }
  }
}

/** The appeal as the store keeps it. */
export function appealRecord(a: DocnetAppeal): AppealRecord {
  return {
    docnetId: a.id,
    regNumber: a.regNumber === '' ? null : a.regNumber,
    regDate: a.regDate ?? null,
    state: a.state,
    modifiedAt: a.modifiedAt,
    appealType: a.appealType ?? null,
    executor: a.executor ?? null,
    executionTerm: a.executionTerm ?? null,
    docnetCitizenId: a.citizenId ?? null,
    docnetExecutorId: a.executorId ?? null,
    file:
      a.file === undefined
        ? null
        : { contentType: a.file.contentType, size: a.file.size, md5: a.file.md5, revision: a.file.revision },
  }
}

/** The executor as the store keeps it. */
export function executorRecord(e: DocnetExecutor): ExecutorRecord {
  return {
    docnetId: e.id,
    docnetUserId: e.userId ?? null,
    fullName: e.fullName,
    shortName: e.shortName,
    positions: e.positions.join('; '),
  }
}

/** The citizen as the store keeps it. */
export function citizenRecord(c: DocnetCitizen): CitizenRecord {
  return {
    docnetId: c.id,
    lastName: c.lastName,
    firstName: c.firstName,
    middleName: c.middleName,
    fullName: c.fullName,
    birthDate: c.birthDate ?? null,
    gender: c.gender,
    postalCode: c.address.postalCode ?? null,
    region: c.address.region ?? null,
    locality: c.address.locality ?? null,
    district: c.address.district ?? null,
    street: c.address.street ?? null,
    building: c.address.building ?? null,
    housing: c.address.housing ?? null,
    room: c.address.room ?? null,
    address: c.address.text ?? null,
    phones: c.address.phones.join(', ') || null,
    emails: c.address.emails.join(', ') || null,
  }
}

/** Whether the appeal is stored, and if so whether every field Suplika keeps is as DocNet has it now. */
export function importStatus(a: AppealRecord, stored: StoredAppeal | undefined): ImportStatus {
  if (stored === undefined) {
    return 'new'
  }

  const time = (d: Date | null) => d?.getTime() ?? null
  const same =
    a.regNumber === stored.regNumber &&
    time(a.regDate) === time(stored.regDate) &&
    a.state === stored.state &&
    a.modifiedAt.getTime() === stored.modifiedAt.getTime() &&
    a.appealType === stored.appealType &&
    a.executor === stored.executor &&
    a.executionTerm === stored.executionTerm &&
    a.docnetCitizenId === stored.docnetCitizenId &&
    a.docnetExecutorId === stored.docnetExecutorId &&
    (a.file?.md5 ?? null) === stored.file?.md5 &&
    (a.file?.size ?? null) === (stored.file?.size ?? null) &&
    (a.file?.contentType ?? null) === (stored.file?.contentType ?? null) &&
    (a.file?.revision ?? null) === (stored.file?.revision ?? null)

  return same ? 'imported' : 'changed'
}

/** Options for an Importer. All are required; the server's entry point sets them. */
export interface ImporterOptions {
  /** Appeals asked for at a time. */
  pageSize: number
  log: (message: string) => void
  /** The current time; a parameter so tests can fix it. */
  now: () => Date
}

/**
 * Lists appeals in DocNet for import and imports the selected ones. It keeps the latest listing in memory, so an
 * import stores what DocNet returned rather than what a request carries, and runs one import at a time.
 */
export class Importer implements ImportApi {
  readonly #src: Source
  readonly #store: ImportStore
  readonly #o: ImporterOptions
  /** The latest listing, newest first. */
  #listing: AppealRecord[] = []
  #imports: Promise<unknown> = Promise.resolve()

  constructor(src: Source, store: ImportStore, o: ImporterOptions) {
    this.#src = src
    this.#store = store
    this.#o = o
  }

  async list(period: Period, executorId?: string): Promise<ListedAppeal[]> {
    if (!Object.hasOwn(periods, period)) {
      throw new Error(`Невідомий період: ${String(period)}`)
    }

    // Suplika's executor, to DocNet's person.
    let docnetExecutorId: number | undefined
    if (executorId !== undefined && executorId !== null) {
      docnetExecutorId = await this.#store.executorDocnetId(executorId)
      if (docnetExecutorId === undefined) throw new Error('Виконавця не знайдено')
    }

    const since = new Date(this.#o.now().getTime() - periods[period] * day)
    // DocNet can filter on the fact executor only, which misses appeals still assigned by their resolution alone: all
    // of the period's appeals are read, and filtered on the executor they resolve to.
    const appeals = (await walkAppeals(this.#src, since, this.#o.pageSize)).filter(
      (a) => docnetExecutorId === undefined || a.executorId === docnetExecutorId,
    )
    this.#listing = appeals.map(appealRecord).reverse()
    this.#o.log(
      `import: listed ${this.#listing.length} appeals modified in ${period}${executorId ? ' for one executor' : ''}`,
    )

    return this.#listed()
  }

  importSelected(docnetIds: number[]): Promise<{ imported: number; appeals: ListedAppeal[] }> {
    const run = this.#imports.then(() => this.#import(docnetIds))
    this.#imports = run.catch(() => {})
    return run
  }

  async #import(docnetIds: number[]): Promise<{ imported: number; appeals: ListedAppeal[] }> {
    const byId = new Map(this.#listing.map((a) => [a.docnetId, a]))
    const selected = [...new Set(docnetIds)].map((id) => byId.get(id))
    if (selected.some((a) => a === undefined)) {
      throw new Error(staleListing)
    }

    // The citizens first, so the appeals can be assigned to them; refreshed from DocNet as they are now.
    const records = selected as AppealRecord[]
    const citizenIds = [...new Set(records.flatMap((a) => (a.docnetCitizenId === null ? [] : [a.docnetCitizenId])))]
    for (let i = 0; i < citizenIds.length; i += 500) {
      const citizens = await this.#src.citizensByIds(citizenIds.slice(i, i + 500))
      await this.#store.saveCitizens(citizens.map(citizenRecord))
    }
    // And the executors, refreshed too.
    const executorIds = [...new Set(records.flatMap((a) => (a.docnetExecutorId === null ? [] : [a.docnetExecutorId])))]
    for (let i = 0; i < executorIds.length; i += 500) {
      const executors = await this.#src.executorsByIds(executorIds.slice(i, i + 500))
      await this.#store.saveExecutors(executors.map(executorRecord))
    }
    await this.#store.saveAppeals(records)
    this.#o.log(`import: imported ${selected.length} appeals`)

    return { imported: selected.length, appeals: await this.#listed() }
  }

  /** The latest listing with each appeal's status against the store as it is now. */
  async #listed(): Promise<ListedAppeal[]> {
    const stored = new Map(
      (await this.#store.appealsByDocnetIds(this.#listing.map((a) => a.docnetId))).map((s) => [s.docnetId, s]),
    )

    return this.#listing.map((a) => {
      const s = stored.get(a.docnetId)
      return {
        docnetId: a.docnetId,
        appealId: s?.id,
        regNumber: a.regNumber,
        regDate: a.regDate?.toISOString() ?? null,
        state: a.state,
        modifiedAt: a.modifiedAt.toISOString(),
        appealType: a.appealType,
        executor: a.executor,
        executionTerm: a.executionTerm,
        hasDocument: a.file !== null,
        status: importStatus(a, s),
      }
    })
  }
}
