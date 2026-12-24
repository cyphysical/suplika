import { BackendMethod } from 'remult'

/** The outcome of a finished sync. Times are ISO 8601 strings. */
export interface SyncOutcome {
  ok: boolean
  /** The error that stopped the sync, when ok is false. */
  error?: string
  appealsSaved: number
  filesStored: number
  /** Files DocNet did not have or that did not match their metadata; they are retried on the next sync. */
  filesFailed: number
  startedAt: string
  finishedAt: string
}

/** Where the sync stands: whether one is running, and how the last one ended. Held in the server's memory only. */
export interface SyncStatus {
  running: boolean
  /** When the running sync started. */
  startedAt?: string
  last?: SyncOutcome
}

/** What the controller needs from the server. The server's SyncService implements it. */
export interface SyncApi {
  start(): SyncStatus
  status(): SyncStatus
}

/** Starts syncs and reports on them. The methods run on the server, which sets SyncController.service. */
export class SyncController {
  /** Set by the server before it serves requests. */
  static service: SyncApi | undefined

  /** Starts a sync in the background and returns at once. Fails while a sync is running. */
  @BackendMethod({ allowed: true, transactional: false })
  static async start(): Promise<SyncStatus> {
    return api().start()
  }

  @BackendMethod({ allowed: true, transactional: false })
  static async status(): Promise<SyncStatus> {
    return api().status()
  }
}

function api(): SyncApi {
  if (SyncController.service === undefined) {
    throw new Error('sync: the server has not set SyncController.service')
  }

  return SyncController.service
}
