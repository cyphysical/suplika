import type { SyncApi, SyncOutcome, SyncStatus } from '../shared/SyncController.js'
import type { SyncCounts } from './sync.js'

/** The message a start fails with while a sync is running. */
export const alreadyRunning = 'Синхронізація вже триває'

/**
 * Runs one sync at a time in this server and remembers how the last one ended. Nothing about the sync is stored:
 * the state lives in memory until the server stops.
 */
export class SyncService implements SyncApi {
  readonly #run: (signal: AbortSignal) => Promise<SyncCounts>
  readonly #log: (message: string) => void
  #running: { startedAt: Date; abort: AbortController; done: Promise<void> } | undefined
  #last: SyncOutcome | undefined

  /** run performs one sync and stops when its signal is aborted. */
  constructor(run: (signal: AbortSignal) => Promise<SyncCounts>, log: (message: string) => void) {
    this.#run = run
    this.#log = log
  }

  /** Starts a sync in the background and returns at once. Throws, changing nothing, while one is running. */
  start(): SyncStatus {
    if (this.#running !== undefined) {
      throw new Error(alreadyRunning)
    }

    const startedAt = new Date()
    const abort = new AbortController()
    const done = this.#run(abort.signal).then(
      (counts) => this.#finish(startedAt, { ok: true, ...counts }),
      (err: unknown) =>
        this.#finish(startedAt, {
          ok: false,
          error: errorMessage(err),
          appealsSaved: 0,
          filesStored: 0,
          filesFailed: 0,
        }),
    )
    this.#running = { startedAt, abort, done }
    this.#log('sync: started')

    return this.status()
  }

  status(): SyncStatus {
    return {
      running: this.#running !== undefined,
      startedAt: this.#running?.startedAt.toISOString(),
      last: this.#last,
    }
  }

  /** Aborts the running sync, if any, and waits until it has ended. */
  async stop(): Promise<void> {
    const running = this.#running
    if (running !== undefined) {
      running.abort.abort(new Error('сервер зупиняється'))
      await running.done
    }
  }

  #finish(startedAt: Date, outcome: Omit<SyncOutcome, 'startedAt' | 'finishedAt'>): void {
    this.#last = { ...outcome, startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString() }
    this.#running = undefined
    this.#log(
      outcome.ok
        ? `sync: done, ${outcome.appealsSaved} appeals saved, ${outcome.filesStored} files stored, ${outcome.filesFailed} failed`
        : `sync: failed: ${outcome.error}`,
    )
  }
}

/** The error's message followed by those of its causes, so "fetch failed" says why, such as a connect timeout. */
export function errorMessage(err: unknown): string {
  const parts: string[] = []
  for (let e: unknown = err; e !== undefined && parts.length < 5; e = e instanceof Error ? e.cause : undefined) {
    const m = e instanceof Error ? e.message : String(e)
    if (m !== '' && !parts.includes(m)) parts.push(m)
  }
  return parts.join(': ')
}
