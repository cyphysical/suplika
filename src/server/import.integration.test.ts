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

    it('lists a week, imports some, lists them as imported, and downloads one scan', async () => {
      const importer = new Importer(client, t.store, { pageSize: 100, log: () => {}, now: () => new Date() })

      const listed = await importer.list('7d')
      expect(listed.every((a) => a.status === 'new')).toBe(true)

      const chosen = listed.slice(0, 5)
      const { imported, appeals } = await importer.importSelected(chosen.map((a) => a.docnetId))
      expect(imported).toBe(chosen.length)
      expect(appeals.filter((a) => a.status === 'imported')).toHaveLength(chosen.length)

      let scan = 'none tried'
      const withDocument = appeals.find((a) => a.status === 'imported' && a.hasDocument)
      if (withDocument) {
        const [stored] = await t.store.appealsByDocnetIds([withDocument.docnetId])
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

      console.log(`listed ${listed.length} appeals of the last week, imported ${imported}; scan: ${scan}`)
    })
  },
)
