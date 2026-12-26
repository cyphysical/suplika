import type { Executor as DocnetExecutor } from '../docnet/index.js'
import type { ExecutorsApi, ListedExecutor } from '../shared/ExecutorsController.js'
import type { ImportStatus } from '../shared/ImportController.js'
import { executorRecord, staleListing } from './importer.js'
import type { ExecutorRecord, StoredExecutor } from './store.js'

/** What the executor import reads from DocNet. The DocNet client satisfies it. */
export interface ExecutorSource {
  listExecutors(signal?: AbortSignal): Promise<DocnetExecutor[]>
  executorsByIds(ids: number[], signal?: AbortSignal): Promise<DocnetExecutor[]>
}

/** What the executor import reads and writes. The Store satisfies it. */
export interface ExecutorStore {
  executorsByDocnetIds(ids: number[]): Promise<StoredExecutor[]>
  saveExecutors(executors: ExecutorRecord[]): Promise<void>
  linkExecutors(): Promise<number>
  staleDocnetIds(kind: 'executors', ids: string[], before?: Date): Promise<number[]>
}

/** Lists DocNet's staff without storing them, and imports the ones selected from the latest listing, one at a time. */
export class ExecutorImporter implements ExecutorsApi {
  readonly #src: ExecutorSource
  readonly #store: ExecutorStore
  readonly #log: (message: string) => void
  #listing: ExecutorRecord[] = []
  #imports: Promise<unknown> = Promise.resolve()

  constructor(src: ExecutorSource, store: ExecutorStore, o: { log: (message: string) => void }) {
    this.#src = src
    this.#store = store
    this.#log = o.log
  }

  async list(): Promise<ListedExecutor[]> {
    this.#listing = (await this.#src.listExecutors()).map(executorRecord)
    this.#log(`executors: listed ${this.#listing.length}`)
    return this.#listed()
  }

  /**
   * Reads the stored executors with these Suplika IDs from DocNet again. With maxAgeSeconds, only those last read longer
   * ago than that, as a page does when it opens. Returns how many it refreshed.
   */
  async refresh(executorIds: string[], maxAgeSeconds?: number): Promise<{ refreshed: number }> {
    const before = maxAgeSeconds ? new Date(Date.now() - maxAgeSeconds * 1000) : undefined
    const ids = await this.#store.staleDocnetIds('executors', [...new Set(executorIds)], before)
    if (ids.length === 0) return { refreshed: 0 }
    const executors = await this.#src.executorsByIds(ids)
    await this.#store.saveExecutors(executors.map(executorRecord))
    return { refreshed: executors.length }
  }

  importSelected(
    docnetIds: number[],
  ): Promise<{ imported: number; appealsLinked: number; executors: ListedExecutor[] }> {
    const run = this.#imports.then(() => this.#import(docnetIds))
    this.#imports = run.catch(() => {})
    return run
  }

  async #import(
    docnetIds: number[],
  ): Promise<{ imported: number; appealsLinked: number; executors: ListedExecutor[] }> {
    const byId = new Map(this.#listing.map((e) => [e.docnetId, e]))
    const selected = [...new Set(docnetIds)].map((id) => byId.get(id))
    if (selected.some((e) => e === undefined)) {
      throw new Error(staleListing)
    }

    await this.#store.saveExecutors(selected as ExecutorRecord[])
    const appealsLinked = await this.#store.linkExecutors()
    this.#log(`executors: imported ${selected.length}, assigned to ${appealsLinked} appeals`)

    return { imported: selected.length, appealsLinked, executors: await this.#listed() }
  }

  async #listed(): Promise<ListedExecutor[]> {
    const stored = new Map(
      (await this.#store.executorsByDocnetIds(this.#listing.map((e) => e.docnetId))).map((s) => [s.docnetId, s]),
    )

    return this.#listing.map((e) => {
      const s = stored.get(e.docnetId)
      return {
        docnetId: e.docnetId,
        executorId: s?.id,
        fullName: e.fullName,
        positions: e.positions,
        status: executorStatus(e, s),
      }
    })
  }
}

/** Whether the executor is stored, and with the same fields as in DocNet. */
export function executorStatus(e: ExecutorRecord, stored: StoredExecutor | undefined): ImportStatus {
  if (stored === undefined) return 'new'
  const same =
    e.docnetUserId === stored.docnetUserId &&
    e.fullName === stored.fullName &&
    e.shortName === stored.shortName &&
    e.positions === stored.positions
  return same ? 'imported' : 'changed'
}
