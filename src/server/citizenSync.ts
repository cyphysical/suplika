import type { Citizen as DocnetCitizen } from '../docnet/index.js'
import { citizenRecord } from './importer.js'
import type { CitizenRecord } from './store.js'

/** What the citizen sync reads from DocNet. The DocNet client satisfies it. */
export interface CitizenSource {
  listCitizens(q: { afterId: number; limit: number }, signal?: AbortSignal): Promise<DocnetCitizen[]>
}

/** What the citizen sync writes. The Store satisfies it. */
export interface CitizenStore {
  saveCitizens(citizens: CitizenRecord[]): Promise<void>
  linkCitizens(): Promise<number>
}

/**
 * Copies DocNet's whole register of citizens into the store, a page at a time by ID, then assigns them to the stored
 * appeals that DocNet links to them and that have no citizen yet. Runs one sync at a time; a second start waits for
 * the first and runs after it.
 */
export class CitizenSync {
  readonly #src: CitizenSource
  readonly #store: CitizenStore
  readonly #log: (message: string) => void
  readonly #pageSize: number
  #running: Promise<unknown> = Promise.resolve()

  constructor(src: CitizenSource, store: CitizenStore, o: { pageSize: number; log: (message: string) => void }) {
    this.#src = src
    this.#store = store
    this.#pageSize = o.pageSize
    this.#log = o.log
  }

  syncAll(): Promise<{ citizens: number; appealsLinked: number }> {
    const run = this.#running.then(() => this.#syncAll())
    this.#running = run.catch(() => {})
    return run
  }

  async #syncAll(): Promise<{ citizens: number; appealsLinked: number }> {
    let afterId = 0
    let citizens = 0
    for (;;) {
      const page = await this.#src.listCitizens({ afterId, limit: this.#pageSize })
      await this.#store.saveCitizens(page.map(citizenRecord))
      citizens += page.length
      if (page.length < this.#pageSize) break
      afterId = page.at(-1)!.id
    }

    const appealsLinked = await this.#store.linkCitizens()
    this.#log(`citizens: synced ${citizens}, assigned to ${appealsLinked} appeals`)
    return { citizens, appealsLinked }
  }
}
