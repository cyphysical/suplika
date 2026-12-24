import { BackendMethod } from 'remult'

/** How far back a listing for import reaches, in days. A month is 30 days and a year 365. */
export const periods = { '1d': 1, '7d': 7, '30d': 30, '90d': 90, '365d': 365 } as const
export type Period = keyof typeof periods

/**
 * An appeal's standing against the store: not stored, stored with the same fields as in DocNet, or stored with
 * different ones.
 */
export type ImportStatus = 'new' | 'imported' | 'changed'

/** An appeal read from DocNet for import. Dates are ISO 8601 strings. */
export interface ListedAppeal {
  /**
   * DocNet's ID, to select the appeal for import. It identifies DocNet's record, not Suplika's: a stored appeal is
   * addressed by appealId.
   */
  docnetId: number
  /** Suplika's ID, when the appeal is stored. */
  appealId?: string
  regNumber: string | null
  regDate: string | null
  state: string
  modifiedAt: string
  appealType: string | null
  executor: string | null
  /** YYYY-MM-DD. */
  executionTerm: string | null
  hasDocument: boolean
  status: ImportStatus
}

/** What the controller needs from the server. The server's Importer implements it. */
export interface ImportApi {
  list(period: Period, executorId?: string): Promise<ListedAppeal[]>
  importSelected(docnetIds: number[]): Promise<{ imported: number; appeals: ListedAppeal[] }>
  refresh(appealIds: string[]): Promise<{ refreshed: number; missing: number }>
}

/** Lists appeals in DocNet for import and imports the selected ones. The methods run on the server. */
export class ImportController {
  /** Set by the server before it serves requests. */
  static importer: ImportApi | undefined

  /**
   * Reads the appeals modified within period before now from DocNet, newest first, and stores nothing. With
   * executorId, Suplika's ID of an executor, only the appeals that person executes.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'import' })
  static async list(period: Period, executorId?: string): Promise<ListedAppeal[]> {
    return api().list(period, executorId)
  }

  /**
   * Stores the selected appeals of the latest listing, and returns how many it stored and the latest listing with
   * updated statuses.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'import' })
  static async importSelected(docnetIds: number[]): Promise<{ imported: number; appeals: ListedAppeal[] }> {
    return api().importSelected(docnetIds)
  }

  /**
   * Reads the stored appeals with these Suplika IDs from DocNet again, with their resolutions, citizens and
   * executors, whatever their modification time. Returns how many it refreshed and how many DocNet no longer shows.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'import' })
  static async refresh(appealIds: string[]): Promise<{ refreshed: number; missing: number }> {
    return api().refresh(appealIds)
  }
}

function api(): ImportApi {
  if (ImportController.importer === undefined) {
    throw new Error('import: the server has not set ImportController.importer')
  }

  return ImportController.importer
}
