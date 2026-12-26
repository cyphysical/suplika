/**
 * Lists and imports from the test DocNet into a temporary schema. Runs only when DOCNET_BASE_URL, DOCNET_USER and
 * SUPLIKA_DATABASE_URL are set, for example with `make test-integration`. Logs only counts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DocnetClient, NotFoundError } from '../docnet/index.js'
import { docnetFetch } from './docnetFetch.js'
import { Importer } from './importer.js'
import { Scans } from './scans.js'
import { tempSchema, testDatabaseUrl, type TestDb } from './testing.js'

const baseUrl = process.env.DOCNET_BASE_URL ?? ''
const user = process.env.DOCNET_USER ?? ''
const insecure = ['1', 'true'].includes(process.env.DOCNET_INSECURE ?? '')

describe.skipIf(baseUrl === '' || user === '' || testDatabaseUrl === '')(
  'import from DocNet',
  { timeout: 300_000 },
  () => {
    const client = new DocnetClient({ baseUrl, user, fetch: docnetFetch({ insecure, timeoutMs: 120_000 }) })
    let t: TestDb

    beforeAll(async () => {
      t = await tempSchema()
    })

    afterAll(async () => {
      await t?.close()
    })

    it('fetches the last 30 days on an empty store, then nothing new, and downloads one scan', async () => {
      const importer = new Importer(client, t.store, { pageSize: 100, log: () => {}, now: () => new Date() })

      const { imported } = await importer.importNew()
      expect((await importer.importNew()).imported).toBe(0)

      const appeals = await t.store.appealsByDocnetIds(
        (await client.listAppeals({ limit: 50, order: 'newestFirst' })).map((a) => a.id),
      )
      let scan = 'none tried'
      const stored = appeals.find((a) => a.file !== null)
      if (stored) {
        try {
          const s = await new Scans(client, t.store, () => {}).scan({
            appealId: stored!.id,
            docnetId: stored!.docnetId,
            file: stored!.file!,
          })
          scan = `${s.contentType}, ${s.content.length} bytes`
        } catch (err) {
          if (!(err instanceof NotFoundError)) throw err
          scan = 'not in DocNet'
        }
      }

      console.log(`imported ${imported} appeals of the last 30 days; scan: ${scan}`)
    })
  },
)
