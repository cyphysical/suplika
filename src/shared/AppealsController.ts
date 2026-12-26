import { BackendMethod } from 'remult'

/** What the controller needs from the server. The server's Store implements it. */
export interface AppealsApi {
  deleteAppeals(ids: string[]): Promise<number>
  assignCitizen(appealId: string, citizenId: string): Promise<void>
  assignExecutor(appealIds: string[], executorId: string | null): Promise<number>
}

/** Changes to the stored appeals. The methods run on the server, which sets AppealsController.store. */
export class AppealsController {
  /** Set by the server before it serves requests. */
  static store: AppealsApi | undefined

  /**
   * Deletes the stored appeals with the given Suplika IDs, and their scans unless another appeal uses the same file.
   * The appeals stay in DocNet and can be imported again. Returns how many were deleted.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'appeals' })
  static async deleteAppeals(ids: string[]): Promise<number> {
    if (AppealsController.store === undefined) {
      throw new Error('appeals: the server has not set AppealsController.store')
    }

    return AppealsController.store.deleteAppeals(ids)
  }

  /**
   * Assigns a different citizen to the appeal, in Suplika only. The change is recorded so a later export can send it
   * to DocNet; assigning DocNet's own citizen again clears it.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'appeals' })
  static async assignCitizen(appealId: string, citizenId: string): Promise<void> {
    if (AppealsController.store === undefined) {
      throw new Error('appeals: the server has not set AppealsController.store')
    }

    return AppealsController.store.assignCitizen(appealId, citizenId)
  }

  /**
   * Assigns an executor to the appeals, in Suplika only, for a later draft resolution in DocNet; null drops the
   * assignment. Assigning the executor DocNet already has drops it too. Returns how many appeals changed.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'appeals' })
  static async assignExecutor(appealIds: string[], executorId: string | null): Promise<number> {
    if (AppealsController.store === undefined) {
      throw new Error('appeals: the server has not set AppealsController.store')
    }

    return AppealsController.store.assignExecutor(appealIds, executorId)
  }
}
