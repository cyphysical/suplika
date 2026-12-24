/** Runs only when SUPLIKA_DATABASE_URL is set, against a temporary schema. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { scanRoutes } from './scanRoute.js'
import { serve, tempSchema, testDatabaseUrl, type TestDb } from './testing.js'

describe.skipIf(testDatabaseUrl === '')('scan route', () => {
  let t: TestDb
  let server: Awaited<ReturnType<typeof serve>>
  const pdf = Buffer.from('%PDF-1.4 \x00\xff binary')
  const stored = { contentType: 'application/pdf', size: pdf.length, md5: 'a'.repeat(32), revision: 1 }
  const ids: Record<string, string> = {}

  beforeAll(async () => {
    t = await tempSchema()
    const base = { regNumber: null, regDate: null, state: 'NEW', modifiedAt: new Date('2026-12-20T10:00:00Z') }
    await t.store.saveAppeals([
      { ...base, docnetId: 11, file: stored },
      { ...base, docnetId: 12, file: { ...stored, md5: 'b'.repeat(32) } },
      { ...base, docnetId: 13, file: null },
    ])
    await t.store.storeFile(stored, pdf)
    const { rows } = await t.pool.query(`select id, docnet_id from ${t.schema}.appeals`)
    for (const r of rows) ids[String(r.docnet_id)] = r.id
    server = await serve(createApp({ db: t.db, controllers: [], routes: scanRoutes(t.store) }))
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

  it('answers 404 for an appeal whose scan is not stored, or that has none', async () => {
    expect((await fetch(`${server.url}/api/appeals/${ids['12']}/scan`)).status).toBe(404)
    expect((await fetch(`${server.url}/api/appeals/${ids['13']}/scan`)).status).toBe(404)
  })
})
