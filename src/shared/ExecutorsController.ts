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
}

/** Lists DocNet's staff and imports the selected people as executors. The methods run on the server. */
export class ExecutorsController {
  /** Set by the server before it serves requests. */
  static importer: ExecutorsApi | undefined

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
