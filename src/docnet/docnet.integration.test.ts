/**
 * Integration tests against a real DocNet server. They run only when DOCNET_BASE_URL and DOCNET_USER are set, for
 * example with `make test-integration`, which reads .env.local. DocNet accepts the login only from whitelisted IP
 * addresses. The server holds real personal data, so the tests log only counts, IDs, sizes and content types.
 */
import { describe, expect, it } from 'vitest'
import { docnetFetch } from '../server/docnetFetch.js'
import { DocnetClient, verifyFile, type Appeal } from './index.js'

const baseUrl = process.env.DOCNET_BASE_URL ?? ''
const user = process.env.DOCNET_USER ?? ''
const insecure = ['1', 'true'].includes(process.env.DOCNET_INSECURE ?? '')

describe.skipIf(baseUrl === '' || user === '')('DocNet', { timeout: 60_000 }, () => {
  const client = new DocnetClient({ baseUrl, user, fetch: docnetFetch({ insecure, timeoutMs: 60_000 }) })

  it('lists the newest appeals', async () => {
    const appeals = await client.listAppeals({ limit: 5, order: 'newestFirst' })

    expect(appeals).toHaveLength(5)
    appeals.forEach((a, i) => {
      expect(a.id).toBeGreaterThan(0)
      if (i > 0) expect(a.modifiedAt.getTime()).toBeLessThanOrEqual(appeals[i - 1]!.modifiedAt.getTime())
    })
    console.log(`listed ${appeals.length} appeals: ${appeals.map((a) => a.id).join(', ')}`)
  })

  it('lists appeals from a position', async () => {
    // Three appeals a little back in time, so later modifications while the test runs do not change the result.
    const newest = await client.listAppeals({ limit: 50, order: 'newestFirst' })
    expect(newest).toHaveLength(50)
    const from = new Date(newest.at(-1)!.modifiedAt.getTime() - 1000)

    const after = await client.listAppeals({ limit: 3, order: 'oldestFirst', modifiedAfter: from })
    expect(after).toHaveLength(3)
    after.forEach((a, i) => {
      expect(a.modifiedAt.getTime()).toBeGreaterThan(from.getTime())
      if (i > 0) {
        const prev = after[i - 1]!
        const ordered =
          a.modifiedAt > prev.modifiedAt || (a.modifiedAt.getTime() === prev.modifiedAt.getTime() && a.id > prev.id)
        expect(ordered, `appeal ${a.id} after ${prev.id}`).toBe(true)
      }
    })

    const first = after[0]!
    const at = await client.listAppeals({ limit: 5, order: 'oldestFirst', modifiedAt: first.modifiedAt })
    expect(at[0]?.id).toBe(first.id)

    const past = await client.listAppeals({
      limit: 5,
      order: 'oldestFirst',
      modifiedAt: first.modifiedAt,
      afterId: first.id,
    })
    for (const a of past) {
      expect(a.id).toBeGreaterThan(first.id)
      expect(a.modifiedAt.getTime()).toBe(first.modifiedAt.getTime())
    }
    console.log(`after ${from.toISOString()}: ${after.map((a) => a.id).join(', ')}; ${past.length} more at the same time`)
  })

  it('downloads a document matching its metadata', async () => {
    const appeals = await client.listAppeals({ limit: 20, order: 'newestFirst' })
    // The newest appeal with a file small enough to keep in memory.
    const appeal = appeals.find((a): a is Appeal & { file: NonNullable<Appeal['file']> } => {
      return a.file !== undefined && a.file.size > 0 && a.file.size < 20 << 20
    })
    expect(appeal, 'an appeal with a file under 20 MB among the newest 20').toBeDefined()

    const content = new Uint8Array(await new Response(await client.appealDocument(appeal!.id)).arrayBuffer())

    verifyFile(content, appeal!.file)
    // The original name can hold a citizen's surname, so it is not logged.
    console.log(`appeal ${appeal!.id}: downloaded ${content.length} bytes of ${appeal!.file.contentType}, size and MD5 match`)
  })
})
