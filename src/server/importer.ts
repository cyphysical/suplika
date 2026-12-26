import type {
  Citizen as DocnetCitizen,
  Appeal as DocnetAppeal,
  AppealQuery,
  Executor as DocnetExecutor,
  OutgoingRequest as DocnetRequest,
  Resolution as DocnetResolution,
} from '../docnet/index.js'
import type { ImportApi } from '../shared/ImportController.js'
import type {
  AppealRecord,
  CitizenRecord,
  ExecutorRecord,
  RequestRecord,
  ResolutionRecord,
  StoredAppeal,
} from './store.js'

/** What listing reads from DocNet. The DocNet client satisfies it; tests use a fake. */
export interface Source {
  listAppeals(q: AppealQuery, signal?: AbortSignal): Promise<DocnetAppeal[]>
  citizensByIds(ids: number[], signal?: AbortSignal): Promise<DocnetCitizen[]>
  executorsByIds(ids: number[], signal?: AbortSignal): Promise<DocnetExecutor[]>
  appealsByIds(ids: number[], signal?: AbortSignal): Promise<DocnetAppeal[]>
  resolutionsOf(appealIds: number[], signal?: AbortSignal): Promise<DocnetResolution[]>
  requestsOf(appealIds: number[], signal?: AbortSignal): Promise<DocnetRequest[]>
}

/** What the import reads from and writes to the store. The Store satisfies it; tests use a fake. */
export interface ImportStore {
  appealsByDocnetIds(ids: number[]): Promise<StoredAppeal[]>
  saveAppeals(appeals: AppealRecord[]): Promise<void>
  saveCitizens(citizens: CitizenRecord[]): Promise<void>
  saveExecutors(executors: ExecutorRecord[]): Promise<void>
  appealDocnetIds(ids: string[]): Promise<number[]>
  /** Of the stored appeals with these Suplika IDs, those last read from DocNet before the given time. */
  appealsImportedBefore(ids: string[], before: Date): Promise<string[]>
  /** How far the fetches of new appeals have reached, by DocNet's clock, or undefined before the first. */
  newAppealsReached(): Promise<Date | undefined>
  setNewAppealsReached(reached: Date): Promise<void>
}

/** How far back the first fetch of new appeals reaches, when Suplika has none yet. */
const firstFetchDays = 30

/**
 * How far before where the last fetch reached the next fetch of new appeals starts: DocNet stamps a record when it is
 * written but another reader sees it only once its transaction commits, which may be later.
 */
const fetchOverlapMs = 10 * 60 * 1000

/** The message an import fails with when it selects a record the latest listing does not hold. */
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
    consideredBy: a.consideredBy ?? null,
    docnetConsideredById: a.consideredById ?? null,
    docnetQuestionGroupId: a.questionGroupId ?? null,
    docnetQuestionId: a.questionId ?? null,
    docnetQuestionIds: a.questionIds?.length ? a.questionIds.join(',') : null,
    summary: a.summary ?? null,
    citizenCategory: a.citizenCategory ?? null,
    citizenSocialStatus: a.citizenSocialStatus ?? null,
    repeatMark: a.repeatMark ?? null,
    file:
      a.file === undefined
        ? null
        : { contentType: a.file.contentType, size: a.file.size, md5: a.file.md5, revision: a.file.revision },
  }
}

/** The resolution as the store keeps it. */
export function resolutionRecord(r: DocnetResolution): ResolutionRecord {
  return {
    docnetId: r.id,
    docnetParentExecutorId: r.parentExecutorId ?? null,
    state: r.state,
    text: r.text ?? null,
    executionTerm: r.executionTerm ?? null,
    signer: r.signer ?? null,
    signedAt: r.signedAt ?? null,
    madeAt: r.madeAt ?? null,
    executors: r.executors.map((x) => ({
      docnetId: x.id,
      role: x.role,
      responsible: x.responsible,
      docnetPersonId: x.personId ?? null,
      name: x.caption ?? null,
      state: x.state ?? null,
      executedAt: x.executedAt ?? null,
    })),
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

/** A request to a provider as the store keeps it. */
export function requestRecord(r: DocnetRequest): RequestRecord {
  return {
    docnetId: r.id,
    state: r.state,
    draftNumber: r.draftNumber ?? null,
    regNumber: r.regNumber ?? null,
    regDate: r.regDate ?? null,
    createdAt: r.createdAt,
    addressee: r.addressee ?? null,
    note: r.note ?? null,
    deliveryWay: r.deliveryWay ?? null,
    hasLetter: r.hasLetter,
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

/** Options for an Importer. All are required; the server's entry point sets them. */
export interface ImporterOptions {
  /** Appeals asked for at a time. */
  pageSize: number
  log: (message: string) => void
  /** The current time; a parameter so tests can fix it. */
  now: () => Date
}

/**
 * Brings appeals from DocNet into Suplika: those created since the last fetch, and stored ones read again. It runs one
 * import at a time.
 */
export class Importer implements ImportApi {
  readonly #src: Source
  readonly #store: ImportStore
  readonly #o: ImporterOptions
  #imports: Promise<unknown> = Promise.resolve()

  constructor(src: Source, store: ImportStore, o: ImporterOptions) {
    this.#src = src
    this.#store = store
    this.#o = o
  }

  /**
   * Stores the appeals DocNet has that Suplika does not, among those modified since shortly before where the last
   * fetch reached (or, before the first, in the last 30 days): every appeal created since the last fetch, and older
   * ones that only now became visible or changed. Appeals already stored are left as they are.
   */
  importNew(): Promise<{ imported: number; since: string }> {
    const run = this.#imports.then(() => this.#importNew())
    this.#imports = run.catch(() => {})
    return run
  }

  async #importNew(): Promise<{ imported: number; since: string }> {
    const latest = await this.#store.newAppealsReached()
    const since =
      latest === undefined
        ? new Date(this.#o.now().getTime() - firstFetchDays * day)
        : new Date(latest.getTime() - fetchOverlapMs)
    const appeals = await walkAppeals(this.#src, since, this.#o.pageSize)
    const stored = new Set((await this.#store.appealsByDocnetIds(appeals.map((a) => a.id))).map((a) => a.docnetId))
    const fresh = appeals.filter((a) => !stored.has(a.id))
    if (fresh.length > 0) await this.#save(fresh.map(appealRecord))
    const reached = appeals.at(-1)?.modifiedAt
    if (reached) await this.#store.setNewAppealsReached(reached)
    this.#o.log(`import: ${fresh.length} new appeals of ${appeals.length} modified since ${since.toISOString()}`)

    return { imported: fresh.length, since: since.toISOString() }
  }

  /**
   * Reads the stored appeals with these Suplika IDs from DocNet again. With maxAgeSeconds, only those last read longer
   * ago than that, so that opening a page again soon after does not read them again.
   */
  refresh(appealIds: string[], maxAgeSeconds?: number): Promise<{ refreshed: number; missing: number }> {
    const run = this.#imports.then(() => this.#refresh(appealIds, maxAgeSeconds))
    this.#imports = run.catch(() => {})
    return run
  }

  async #refresh(appealIds: string[], maxAgeSeconds?: number): Promise<{ refreshed: number; missing: number }> {
    let ids = [...new Set(appealIds)]
    if (maxAgeSeconds !== undefined && maxAgeSeconds !== null) {
      ids = await this.#store.appealsImportedBefore(ids, new Date(this.#o.now().getTime() - maxAgeSeconds * 1000))
      if (ids.length === 0) return { refreshed: 0, missing: 0 }
    }
    const docnetIds = await this.#store.appealDocnetIds(ids)
    const appeals = await this.#src.appealsByIds(docnetIds)
    await this.#save(appeals.map(appealRecord))
    const missing = docnetIds.length - appeals.length
    this.#o.log(`import: refreshed ${appeals.length} appeals${missing > 0 ? `, ${missing} not found in DocNet` : ''}`)

    return { refreshed: appeals.length, missing }
  }

  /**
   * Saves appeals as DocNet has them now, with their citizens, executors and resolutions read afresh. The citizens and
   * executors go first, so the appeals can be linked to them.
   */
  async #save(records: AppealRecord[]): Promise<void> {
    const citizenIds = [...new Set(records.flatMap((a) => (a.docnetCitizenId === null ? [] : [a.docnetCitizenId])))]
    for (let i = 0; i < citizenIds.length; i += 500) {
      const citizens = await this.#src.citizensByIds(citizenIds.slice(i, i + 500))
      await this.#store.saveCitizens(citizens.map(citizenRecord))
    }
    // Resolutions change without changing their appeal, so they are always read again.
    const resolutions = await this.#src.resolutionsOf(records.map((a) => a.docnetId))
    const byAppeal = new Map<number, DocnetResolution[]>()
    for (const r of resolutions) byAppeal.set(r.appealId, [...(byAppeal.get(r.appealId) ?? []), r])

    // Everyone executing or considering the appeals or named in their resolutions, refreshed, so they link to executors.
    const executorIds = [
      ...new Set([
        ...records.flatMap((a) => [a.docnetExecutorId, a.docnetConsideredById].filter((id) => id !== null)),
        ...resolutions.flatMap((r) => r.executors.flatMap((x) => (x.personId === undefined ? [] : [x.personId]))),
      ]),
    ]
    for (let i = 0; i < executorIds.length; i += 500) {
      const executors = await this.#src.executorsByIds(executorIds.slice(i, i + 500))
      await this.#store.saveExecutors(executors.map(executorRecord))
    }

    // Requests to providers, read afresh too, as they change without changing their appeal.
    const requests = await this.#src.requestsOf(records.map((a) => a.docnetId))

    await this.#store.saveAppeals(
      records.map((a) => ({
        ...a,
        resolutions: (byAppeal.get(a.docnetId) ?? []).map(resolutionRecord),
        requests: requests.filter((r) => r.appealId === a.docnetId).map(requestRecord),
      })),
    )
  }
}
