/** Runs only when SUPLIKA_DATABASE_URL is set, against a temporary schema. */
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { NotFoundError } from '../docnet/index.js'
import { createApp } from './app.js'
import { scanRoutes } from './scanRoute.js'
import { Scans } from './scans.js'
import { serve, tempSchema, testDatabaseUrl, type TestDb } from './testing.js'

describe.skipIf(testDatabaseUrl === '')('scan route', () => {
  let t: TestDb
  let server: Awaited<ReturnType<typeof serve>>
  const pdf = Buffer.from('%PDF-1.4 \x00\xff binary')
  const stored = { contentType: 'application/pdf', size: pdf.length, md5: 'a'.repeat(32), revision: 1 }
  const fresh = Buffer.from('%PDF-1.4 downloaded')
  const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex')
  const ids: Record<string, string> = {}
  // DocNet: appeal 12 has a file matching its metadata, 14 a different one, and the rest none.
  const docnet = {
    downloads: 0,
    async appealDocument(id: number) {
      this.downloads++
      if (id === 12) return new Response(fresh).body!
      if (id === 14) return new Response(Buffer.from('other')).body!
      throw new NotFoundError(404, 'Not Found')
    },
  }

  beforeAll(async () => {
    t = await tempSchema()
    const base = {
      appealType: null,
      executor: null,
      executionTerm: null,
      docnetCitizenId: null,
      docnetExecutorId: null,
      consideredBy: null,
      docnetConsideredById: null,
      docnetQuestionGroupId: null,
      docnetQuestionId: null,
      docnetQuestionIds: null,
      summary: null,
      citizenCategory: null,
      citizenSocialStatus: null,
      repeatMark: null,
      regNumber: null,
      regDate: null,
      state: 'NEW',
      modifiedAt: new Date('2026-12-20T10:00:00Z'),
    }
    await t.store.saveAppeals([
      { ...base, docnetId: 11, file: stored },
      { ...base, docnetId: 12, file: { ...stored, size: fresh.length, md5: md5(fresh) } },
      { ...base, docnetId: 13, file: null },
      { ...base, docnetId: 14, file: { ...stored, md5: 'c'.repeat(32) } },
      { ...base, docnetId: 15, file: { ...stored, md5: 'd'.repeat(32) } },
    ])
    await t.store.storeFile(stored, pdf)
    const { rows } = await t.pool.query(`select id, docnet_id from ${t.schema}.appeals`)
    for (const r of rows) ids[String(r.docnet_id)] = r.id
    server = await serve(
      createApp({ db: t.db, controllers: [], routes: [scanRoutes(t.store, new Scans(docnet, t.store, () => {}))] }),
    )
  })

  afterAll(async () => {
    await server?.close()
    await t?.close()
  })

  it('serves the stored scan inline with its content type and no file name', async () => {
    const resp = await fetch(`${server.url}/api/appeals/${ids['11']}/scan`)

    expect(resp.status).toBe(200)
    expect(resp.headers.get('content-type')).toBe('application/pdf')
    expect(resp.headers.get('content-disposition')).toBe('inline')
    expect(Buffer.from(await resp.arrayBuffer()).equals(pdf)).toBe(true)
  })

  it.each([
    ['an unknown UUID', '0190f3a2-0000-7000-8000-000000000000'],
    ['a DocNet ID', '11'],
  ])('answers 404 for %s', async (_, id) => {
    expect((await fetch(`${server.url}/api/appeals/${id}/scan`)).status).toBe(404)
  })

  it('downloads a scan not stored yet on the first request, and serves it from the store after', async () => {
    const first = await fetch(`${server.url}/api/appeals/${ids['12']}/scan`)
    const second = await fetch(`${server.url}/api/appeals/${ids['12']}/scan`)

    expect(first.status).toBe(200)
    expect(Buffer.from(await first.arrayBuffer()).equals(fresh)).toBe(true)
    expect(second.status).toBe(200)
    expect(docnet.downloads).toBe(1)
  })

  it('answers 404 for an appeal without a document, or whose file DocNet does not have', async () => {
    const none = await fetch(`${server.url}/api/appeals/${ids['13']}/scan`)
    const missing = await fetch(`${server.url}/api/appeals/${ids['15']}/scan`)

    expect([none.status, await none.text()]).toEqual([404, 'У звернення немає основного документа'])
    expect([missing.status, await missing.text()]).toEqual([404, 'Скану немає в DocNet'])
  })

  it('answers 502 for a file that does not match its metadata', async () => {
    const resp = await fetch(`${server.url}/api/appeals/${ids['14']}/scan`)

    expect(resp.status).toBe(502)
    expect(await resp.text()).toContain('не збігається')
  })
})
