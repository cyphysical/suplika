import { BackendMethod } from 'remult'

/** What the controller needs from the server. The server's CitizenSync implements it. */
export interface CitizensApi {
  syncAll(): Promise<{ citizens: number; appealsLinked: number }>
}

/** Syncs DocNet's register of citizens. The method runs on the server, which sets CitizensController.sync. */
export class CitizensController {
  /** Set by the server before it serves requests. */
  static sync: CitizensApi | undefined

  /**
   * Copies every citizen in DocNet into Suplika, updating those already stored, and assigns them to stored appeals
   * that had no citizen yet. Returns how many citizens it read and how many appeals it assigned.
   */
  @BackendMethod({ allowed: true, transactional: false })
  static async syncAll(): Promise<{ citizens: number; appealsLinked: number }> {
    if (CitizensController.sync === undefined) {
      throw new Error('citizens: the server has not set CitizensController.sync')
    }

    return CitizensController.sync.syncAll()
  }
}
