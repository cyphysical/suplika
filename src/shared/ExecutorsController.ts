import { BackendMethod } from 'remult'
import type { ImportStatus } from './ImportController.js'

/** A staff member read from DocNet for import. */
export interface ListedExecutor {
  /** DocNet's ID, to select the person for import. */
  docnetId: number
  /** Suplika's ID, when the executor is stored. */
  executorId?: string
  fullName: string
  /** Separated by «; ». */
  positions: string
  status: ImportStatus
}

/** What the controller needs from the server. The server's ExecutorImporter implements it. */
export interface ExecutorsApi {
  list(): Promise<ListedExecutor[]>
  importSelected(docnetIds: number[]): Promise<{ imported: number; appealsLinked: number; executors: ListedExecutor[] }>
  refresh(executorIds: string[], maxAgeSeconds?: number): Promise<{ refreshed: number }>
}

/** What the controller needs from the store. The server's Store implements it. */
export interface ExecutorsStore {
  deleteExecutors(ids: string[]): Promise<number>
}

/**
 * Lists DocNet's staff, imports the selected people as executors, and deletes stored ones. The methods run on the
 * server.
 */
export class ExecutorsController {
  /** Set by the server before it serves requests. */
  static importer: ExecutorsApi | undefined
  /** Set by the server before it serves requests. */
  static store: ExecutorsStore | undefined

  /**
   * Deletes the executors with the given Suplika IDs from Suplika, and returns how many it deleted. Their appeals keep
   * the executor's name but lose the link until the executors are imported again. DocNet keeps them.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'executors' })
  static async deleteExecutors(ids: string[]): Promise<number> {
    if (ExecutorsController.store === undefined) {
      throw new Error('executors: the server has not set ExecutorsController.store')
    }

    return ExecutorsController.store.deleteExecutors(ids)
  }

  /**
   * Reads the stored executors with these Suplika IDs from DocNet again. With maxAgeSeconds, only those last read longer
   * ago than that, as a page does when it opens. Returns how many it refreshed.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'executors' })
  static async refresh(executorIds: string[], maxAgeSeconds?: number): Promise<{ refreshed: number }> {
    return api().refresh(executorIds, maxAgeSeconds)
  }

  /** Reads everyone who holds a position in DocNet, by name, and stores nothing. */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'executors' })
  static async list(): Promise<ListedExecutor[]> {
    return api().list()
  }

  /**
   * Stores the selected people of the latest listing, assigns them to stored appeals that name them and had no
   * executor, and returns the counts and the latest listing with updated statuses.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'executors' })
  static async importSelected(
    docnetIds: number[],
  ): Promise<{ imported: number; appealsLinked: number; executors: ListedExecutor[] }> {
    return api().importSelected(docnetIds)
  }
}

function api(): ExecutorsApi {
  if (ExecutorsController.importer === undefined) {
    throw new Error('executors: the server has not set ExecutorsController.importer')
  }

  return ExecutorsController.importer
}
