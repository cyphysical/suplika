import type { CitizenAppeal, Citizen as DocnetCitizen, Option } from '../docnet/index.js'
import { citizenRecord } from './importer.js'
import type { Store } from './store.js'

/** What the lookups read from DocNet. The DocNet client satisfies it. */
export interface LookupSource {
  searchCitizens(q: { name: string; gender?: string; limit: number }, signal?: AbortSignal): Promise<DocnetCitizen[]>
  appealCounts(personIds: number[], signal?: AbortSignal): Promise<Map<number, number>>
  citizenAppeals(personId: number, limit: number, signal?: AbortSignal): Promise<CitizenAppeal[]>
  citizenOptions(signal?: AbortSignal): Promise<{ categories: Option[]; socialStatuses: Option[] }>
}

/** A citizen DocNet found, stored in Suplika, with how many appeals of theirs DocNet has. */
export interface FoundCitizen {
  citizenId: string
  fullName: string
  birthDate: string | undefined
  address: string | undefined
  appealsInDocNet: number
}

/** One of a citizen's appeals in DocNet, with its executor as a Suplika executor when Suplika has them. */
export interface CitizenAppealView {
  regNumber: string | undefined
  regDate: string | undefined
  state: string
  question: string | undefined
  summary: string | undefined
  executorId: string | undefined
  executor: string | undefined
  /** In Suplika, if the appeal is imported. */
  appealId: string | undefined
}

/**
 * Reads from DocNet what the assistant needs beyond Suplika's own copy, with Suplika's IDs in place of DocNet's: the
 * citizens it finds are stored in Suplika, like any imported citizen, so the assistant can refer to them.
 */
export class DocnetLookups {
  readonly #src: LookupSource
  readonly #store: Store

  constructor(src: LookupSource, store: Store) {
    this.#src = src
    this.#store = store
  }

  /** Finds citizens in DocNet whose full name contains name, at most limit, and stores them in Suplika. */
  async findCitizens(name: string, limit: number): Promise<{ citizens: FoundCitizen[]; more: boolean }> {
    const q = name.replace(/[%_]/g, ' ').trim().replace(/\s+/g, ' ')
    if (q.length < 2) throw new Error('Потрібно щонайменше 2 літери імені')
    const found = await this.#src.searchCitizens({ name: q, limit: limit + 1 })
    const shown = found.slice(0, limit)
    await this.#store.saveCitizens(shown.map(citizenRecord))
    await this.#store.linkCitizens()
    const [stored, counts] = await Promise.all([
      this.#store.citizensByDocnetIds(shown.map((c) => c.id)),
      this.#src.appealCounts(shown.map((c) => c.id)),
    ])
    const ids = new Map(stored.map((s) => [s.docnetId, s.id]))
    return {
      more: found.length > limit,
      citizens: shown.flatMap((c) => {
        const citizenId = ids.get(c.id)
        if (citizenId === undefined) return []
        const a = c.address
        const address = [a.postalCode, a.region, a.locality, a.district, a.street, a.building, a.room]
          .filter(Boolean)
          .join(', ')
        return [
          {
            citizenId,
            fullName: c.fullName,
            birthDate: c.birthDate,
            address: address || undefined,
            appealsInDocNet: counts.get(c.id) ?? 0,
          },
        ]
      }),
    }
  }

  /** The citizen's appeals in DocNet, newest registered first, at most limit. */
  async citizenAppeals(citizenId: string, limit: number): Promise<CitizenAppealView[]> {
    const personId = await this.#store.citizenDocnetId(citizenId)
    if (personId === undefined) throw new Error('Громадянина не знайдено в Супліці')
    const found = await this.#src.citizenAppeals(personId, limit)
    const [executors, appeals] = await Promise.all([
      this.#store.executorsByDocnetIds([...new Set(found.flatMap((a) => (a.executorId ? [a.executorId] : [])))]),
      this.#store.appealsByDocnetIds(found.map((a) => a.id)),
    ])
    const executorIds = new Map(executors.map((e) => [e.docnetId, e.id]))
    const appealIds = new Map(appeals.map((a) => [a.docnetId, a.id]))
    return found.map((a) => ({
      regNumber: a.regNumber,
      regDate: a.regDate?.toISOString().slice(0, 10),
      state: a.state,
      question: a.question,
      summary: a.summary,
      executorId: a.executorId === undefined ? undefined : executorIds.get(a.executorId),
      executor: a.executor,
      appealId: appealIds.get(a.id),
    }))
  }

  /** DocNet's lists «Категорія» and «Соціальний стан». */
  citizenOptions(): Promise<{ categories: Option[]; socialStatuses: Option[] }> {
    return this.#src.citizenOptions()
  }
}
