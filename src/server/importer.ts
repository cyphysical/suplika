import type {
  Citizen as DocnetCitizen,
  Appeal as DocnetAppeal,
  AppealQuery,
  Executor as DocnetExecutor,
  Resolution as DocnetResolution,
} from '../docnet/index.js'
import {
  periods,
  type ImportApi,
  type ImportStatus,
  type ListedAppeal,
  type Period,
} from '../shared/ImportController.js'
import type { AppealRecord, CitizenRecord, ExecutorRecord, ResolutionRecord, StoredAppeal } from './store.js'

/** What listing reads from DocNet. The DocNet client satisfies it; tests use a fake. */
export interface Source {
  listAppeals(q: AppealQuery, signal?: AbortSignal): Promise<DocnetAppeal[]>
  citizensByIds(ids: number[], signal?: AbortSignal): Promise<DocnetCitizen[]>
  executorsByIds(ids: number[], signal?: AbortSignal): Promise<DocnetExecutor[]>
  appealsByIds(ids: number[], signal?: AbortSignal): Promise<DocnetAppeal[]>
  resolutionsOf(appealIds: number[], signal?: AbortSignal): Promise<DocnetResolution[]>
}

/** What the import reads from and writes to the store. The Store satisfies it; tests use a fake. */
export interface ImportStore {
  appealsByDocnetIds(ids: number[]): Promise<StoredAppeal[]>
  saveAppeals(appeals: AppealRecord[]): Promise<void>
  saveCitizens(citizens: CitizenRecord[]): Promise<void>
  saveExecutors(executors: ExecutorRecord[]): Promise<void>
  executorDocnetId(executorId: string): Promise<number | undefined>
  appealDocnetIds(ids: string[]): Promise<number[]>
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
    a.docnetQuestionGroupId === stored.docnetQuestionGroupId &&
    a.docnetQuestionId === stored.docnetQuestionId &&
    a.docnetQuestionIds === stored.docnetQuestionIds &&
    a.summary === stored.summary &&
    a.citizenCategory === stored.citizenCategory &&
    a.citizenSocialStatus === stored.citizenSocialStatus &&
    a.repeatMark === stored.repeatMark &&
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

    await this.#save(selected as AppealRecord[])
    this.#o.log(`import: imported ${selected.length} appeals`)

    return { imported: selected.length, appeals: await this.#listed() }
  }

  refresh(appealIds: string[]): Promise<{ refreshed: number; missing: number }> {
    const run = this.#imports.then(() => this.#refresh(appealIds))
    this.#imports = run.catch(() => {})
    return run
  }

  async #refresh(appealIds: string[]): Promise<{ refreshed: number; missing: number }> {
    const docnetIds = await this.#store.appealDocnetIds([...new Set(appealIds)])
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

    // Everyone executing the appeals or named in their resolutions, refreshed, so resolutions link to executors.
    const executorIds = [
      ...new Set([
        ...records.flatMap((a) => (a.docnetExecutorId === null ? [] : [a.docnetExecutorId])),
        ...resolutions.flatMap((r) => r.executors.flatMap((x) => (x.personId === undefined ? [] : [x.personId]))),
      ]),
    ]
    for (let i = 0; i < executorIds.length; i += 500) {
      const executors = await this.#src.executorsByIds(executorIds.slice(i, i + 500))
      await this.#store.saveExecutors(executors.map(executorRecord))
    }

    await this.#store.saveAppeals(
      records.map((a) => ({ ...a, resolutions: (byAppeal.get(a.docnetId) ?? []).map(resolutionRecord) })),
    )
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
