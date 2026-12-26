import type { Citizen as DocnetCitizen } from '../docnet/index.js'
import type { CitizenSearch, CitizensApi, ListedCitizen } from '../shared/CitizensController.js'
import { searchableGenders } from '../shared/Citizen.js'
import type { ImportStatus } from '../shared/ImportController.js'
import { citizenRecord, staleListing } from './importer.js'
import { citizenFieldNames, type CitizenRecord, type StoredCitizen } from './store.js'

/** What the citizen import reads from DocNet. The DocNet client satisfies it. */
export interface CitizenSource {
  searchCitizens(q: { name: string; gender?: string; limit: number }, signal?: AbortSignal): Promise<DocnetCitizen[]>
  citizensByIds(ids: number[], signal?: AbortSignal): Promise<DocnetCitizen[]>
}

/** What the citizen import reads and writes. The Store satisfies it. */
export interface CitizenStore {
  citizensByDocnetIds(ids: number[]): Promise<StoredCitizen[]>
  saveCitizens(citizens: CitizenRecord[]): Promise<void>
  linkCitizens(): Promise<number>
  staleDocnetIds(kind: 'citizens', ids: string[], before?: Date): Promise<number[]>
}

/** The fewest letters a search takes: shorter ones match much of the register. */
export const minSearchLength = 2

/**
 * Finds citizens in DocNet by name without storing them, and imports the ones selected from the latest search. Imports
 * run one at a time.
 */
export class CitizenImporter implements CitizensApi {
  readonly #src: CitizenSource
  readonly #store: CitizenStore
  readonly #o: { limit: number; log: (message: string) => void }
  #found: CitizenRecord[] = []
  #more = false
  #imports: Promise<unknown> = Promise.resolve()

  constructor(src: CitizenSource, store: CitizenStore, o: { limit: number; log: (message: string) => void }) {
    this.#src = src
    this.#store = store
    this.#o = o
  }

  async search(name: string, gender?: string): Promise<CitizenSearch> {
    if (gender !== undefined && gender !== null && !(searchableGenders as readonly string[]).includes(gender)) {
      throw new Error(`Невідома стать: ${String(gender)}`)
    }

    // DocNet's like treats % and _ as wildcards; a name has neither.
    const q = String(name).replace(/[%_]/g, ' ').trim().replace(/\s+/g, ' ')
    if (q.length < minSearchLength) {
      throw new Error(`Введіть щонайменше ${minSearchLength} літери`)
    }

    // One more than shown, to tell whether DocNet has more.
    const found = await this.#src.searchCitizens({ name: q, gender: gender ?? undefined, limit: this.#o.limit + 1 })
    this.#more = found.length > this.#o.limit
    this.#found = found.slice(0, this.#o.limit).map(citizenRecord)
    this.#o.log(`citizens: search found ${this.#found.length}${this.#more ? '+' : ''}`)

    return this.#listed()
  }

  /**
   * Reads the stored citizens with these Suplika IDs from DocNet again. With maxAgeSeconds, only those last read longer
   * ago than that, as a page does when it opens. Returns how many it refreshed.
   */
  async refresh(citizenIds: string[], maxAgeSeconds?: number): Promise<{ refreshed: number }> {
    const before = maxAgeSeconds ? new Date(Date.now() - maxAgeSeconds * 1000) : undefined
    const ids = await this.#store.staleDocnetIds('citizens', [...new Set(citizenIds)], before)
    if (ids.length === 0) return { refreshed: 0 }
    const citizens = await this.#src.citizensByIds(ids)
    await this.#store.saveCitizens(citizens.map(citizenRecord))
    return { refreshed: citizens.length }
  }

  importSelected(docnetIds: number[]): Promise<{ imported: number; appealsLinked: number; found: CitizenSearch }> {
    const run = this.#imports.then(() => this.#import(docnetIds))
    this.#imports = run.catch(() => {})
    return run
  }

  async #import(docnetIds: number[]): Promise<{ imported: number; appealsLinked: number; found: CitizenSearch }> {
    const byId = new Map(this.#found.map((c) => [c.docnetId, c]))
    const selected = [...new Set(docnetIds)].map((id) => byId.get(id))
    if (selected.some((c) => c === undefined)) {
      throw new Error(staleListing)
    }

    await this.#store.saveCitizens(selected as CitizenRecord[])
    const appealsLinked = await this.#store.linkCitizens()
    this.#o.log(`citizens: imported ${selected.length}, assigned to ${appealsLinked} appeals`)

    return { imported: selected.length, appealsLinked, found: await this.#listed() }
  }

  async #listed(): Promise<CitizenSearch> {
    const stored = new Map(
      (await this.#store.citizensByDocnetIds(this.#found.map((c) => c.docnetId))).map((s) => [s.docnetId, s]),
    )
    const citizens: ListedCitizen[] = this.#found.map((c) => {
      const s = stored.get(c.docnetId)
      return {
        docnetId: c.docnetId,
        citizenId: s?.id,
        fullName: c.fullName,
        birthDate: c.birthDate,
        gender: c.gender,
        address: c.address,
        status: citizenStatus(c, s),
      }
    })

    return { citizens, more: this.#more }
  }
}

/** Whether the citizen is stored, and with the same fields as in DocNet. */
export function citizenStatus(c: CitizenRecord, stored: StoredCitizen | undefined): ImportStatus {
  if (stored === undefined) return 'new'
  const same = citizenFieldNames.every((k) => c[k] === stored[k])
  return same ? 'imported' : 'changed'
}
