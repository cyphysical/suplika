import { BackendMethod } from 'remult'

/**
 * A record's standing against the store, in a listing of citizens or executors: not stored, stored with the same
 * fields as in DocNet, or stored with different ones.
 */
export type ImportStatus = 'new' | 'imported' | 'changed'

/** What the controller needs from the server. The server's Importer implements it. */
export interface ImportApi {
  refresh(appealIds: string[], maxAgeSeconds?: number): Promise<{ refreshed: number; missing: number }>
  importNew(): Promise<{ imported: number; since: string }>
}

/** Brings appeals from DocNet into Suplika: new ones, and stored ones read again. The methods run on the server. */
export class ImportController {
  /** Set by the server before it serves requests. */
  static importer: ImportApi | undefined

  /**
   * Reads the stored appeals with these Suplika IDs from DocNet again, with their resolutions, citizens and
   * executors, whatever their modification time. With maxAgeSeconds, only those last read longer ago than that, as a
   * page does when it opens. Returns how many it refreshed and how many DocNet no longer shows.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'import' })
  static async refresh(appealIds: string[], maxAgeSeconds?: number): Promise<{ refreshed: number; missing: number }> {
    return api().refresh(appealIds, maxAgeSeconds)
  }

  /**
   * Stores the appeals DocNet created since the last fetch (and older ones that only now became visible), leaving
   * stored ones as they are. Returns how many it stored and from when it looked.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'import' })
  static async importNew(): Promise<{ imported: number; since: string }> {
    return api().importNew()
  }
}

function api(): ImportApi {
  if (ImportController.importer === undefined) {
    throw new Error('import: the server has not set ImportController.importer')
  }

  return ImportController.importer
}
