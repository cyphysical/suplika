/** Runs only when SUPLIKA_DATABASE_URL is set, against a temporary schema. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { serve, tempSchema, testDatabaseUrl, type TestDb } from './testing.js'

describe.skipIf(testDatabaseUrl === '')('API', () => {
  let t: TestDb
  let server: Awaited<ReturnType<typeof serve>>

  beforeAll(async () => {
    t = await tempSchema()
    await t.store.saveAppeals([
      {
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
        docnetId: 1,
        regNumber: '1/26',
        regDate: new Date('2026-12-01'),
        state: 'ONCONSIDERATION',
        modifiedAt: new Date('2026-12-20T10:00:00Z'),
        file: { contentType: 'application/pdf', size: 3, md5: 'a'.repeat(32), revision: 1 },
      },
      {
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
        docnetId: 2 ** 40,
        regNumber: null,
        regDate: null,
        state: 'NEW',
        modifiedAt: new Date('2026-12-21T10:00:00Z'),
        file: null,
      },
    ])
    await t.store.storeFile(
      { contentType: 'application/pdf', size: 3, md5: 'a'.repeat(32), revision: 1 },
      Buffer.from('pdf'),
    )
    server = await serve(createApp({ db: t.db, controllers: [] }))
  })

  afterAll(async () => {
    await server?.close()
    await t?.close()
  })

  it('lists appeals newest first, without DocNet IDs', async () => {
    const resp = await fetch(`${server.url}/api/appeals`)
    expect(resp.status).toBe(200)
    const appeals = (await resp.json()) as Record<string, unknown>[]

    expect(appeals.map((a) => a.state)).toEqual(['NEW', 'ONCONSIDERATION'])
    expect(appeals[1]).toMatchObject({ regNumber: '1/26', scanStored: true, fileContentType: 'application/pdf' })
    expect(appeals[0]).toMatchObject({ regNumber: null, scanStored: false })
    for (const a of appeals) {
      expect(a).not.toHaveProperty('docnetId')
      expect(a.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/)
    }
  })

  it('refuses writes to appeals', async () => {
    const [a] = (await (await fetch(`${server.url}/api/appeals`)).json()) as { id: string }[]
    const json = { 'Content-Type': 'application/json' }
    const body = JSON.stringify({ state: 'X' })

    expect((await fetch(`${server.url}/api/appeals`, { method: 'POST', headers: json, body })).status).toBe(403)
    expect((await fetch(`${server.url}/api/appeals/${a!.id}`, { method: 'PUT', headers: json, body })).status).toBe(403)
    expect((await fetch(`${server.url}/api/appeals/${a!.id}`, { method: 'DELETE' })).status).toBe(403)
    expect((await t.store.appeal(a!.id))?.state).not.toBe('X')
  })

  it('exposes no files', async () => {
    const resp = await fetch(`${server.url}/api/files`)
    expect(resp.status).not.toBe(200)
  })
})
