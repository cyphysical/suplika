/**
 * Syncs from the test DocNet into a temporary schema. Runs only when DOCNET_BASE_URL, DOCNET_USER and
 * SUPLIKA_DATABASE_URL are set, for example with `make test-integration`. Logs only counts and IDs.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DocnetClient } from '../docnet/index.js'
import { docnetFetch } from './docnetFetch.js'
import { sync } from './sync.js'
import { tempSchema, testDatabaseUrl, type TestDb } from './testing.js'

const baseUrl = process.env.DOCNET_BASE_URL ?? ''
const user = process.env.DOCNET_USER ?? ''
const insecure = ['1', 'true'].includes(process.env.DOCNET_INSECURE ?? '')

describe.skipIf(baseUrl === '' || user === '' || testDatabaseUrl === '')('sync from DocNet', { timeout: 300_000 }, () => {
  const client = new DocnetClient({ baseUrl, user, fetch: docnetFetch({ insecure, timeoutMs: 120_000 }) })
  let t: TestDb

  beforeAll(async () => {
    t = await tempSchema()
  })

  afterAll(async () => {
    await t?.close()
  })

  it('syncs the latest appeals, then continues from the newest stored one', async () => {
    // A look-back reaching just past the 5th newest appeal keeps the first sync short.
    const newest = await client.listAppeals({ limit: 5, order: 'newestFirst' })
    const now = new Date()
    const lookbackMs = now.getTime() - newest.at(-1)!.modifiedAt.getTime() + 1000
    const log: string[] = []
    const o = { pageSize: 100, lookbackMs, overlapMs: 0, log: (m: string) => log.push(m), now: () => now }

    const first = await sync(client, t.store, o)

    expect(first.appealsSaved).toBeGreaterThanOrEqual(5)
    expect(await t.store.pendingFiles(100, new Set())).toHaveLength(first.filesFailed)
    const pos1 = await t.store.position()
    expect(pos1).toBeDefined()

    const second = await sync(client, t.store, { ...o, now: () => new Date() })
    const pos2 = await t.store.position()

    expect(pos2!.modifiedAt.getTime()).toBeGreaterThanOrEqual(pos1!.modifiedAt.getTime())
    // A file that failed in the first sync is tried again in the second.
    expect(second.filesFailed).toBeGreaterThanOrEqual(first.filesFailed)
    console.log(
      `first sync: ${first.appealsSaved} appeals, ${first.filesStored} files stored, ${first.filesFailed} failed; ` +
        `second: ${second.appealsSaved} appeals, ${second.filesStored} files, ${second.filesFailed} failed`,
    )
  })
})
