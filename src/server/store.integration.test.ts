/** Runs only when SUPLIKA_DATABASE_URL is set, against a temporary schema per test. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppealRecord, FileInfo } from './store.js'
import { tempSchema, testDatabaseUrl, type TestDb } from './testing.js'

const scan = (md5: string): FileInfo => ({ contentType: 'application/pdf', size: 3, md5, revision: 1 })

const appeal = (docnetId: number, modifiedAt: string, extra: Partial<AppealRecord> = {}): AppealRecord => ({
  docnetId,
  regNumber: `${docnetId}/26`,
  regDate: new Date('2026-12-01T09:00:00Z'),
  state: 'ONCONSIDERATION',
  modifiedAt: new Date(modifiedAt),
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
  file: scan('a'.repeat(32)),
  ...extra,
})

describe.skipIf(testDatabaseUrl === '')('store', () => {
  let t: TestDb

  beforeEach(async () => {
    t = await tempSchema()
  })

  afterEach(async () => {
    await t.close()
  })

  describe('appeals stored as imported', () => {
    it('replaces the fields of an appeal saved again and keeps its ID', async () => {
      await t.store.saveAppeals([appeal(1, '2026-12-20T10:00:00Z')])
      const [{ id }] = (await t.pool.query(`select id from ${t.schema}.appeals`)).rows

      await t.store.saveAppeals([appeal(1, '2026-12-20T11:00:00Z', { state: 'ONEXECUTION' })])

      const { rows } = await t.pool.query(`select id, state from ${t.schema}.appeals`)
      expect(rows).toEqual([{ id, state: 'ONEXECUTION' }])
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/)
    })

    it('saves a page in one transaction', async () => {
      // The second appeal's modification time is not a date, which the database refuses, so neither is saved.
      await expect(t.store.saveAppeals([appeal(1, '2026-12-20T10:00:00Z'), appeal(2, 'not a date')])).rejects.toThrow()
      expect(await rowCount(t, 'appeals')).toBe(0)
    })
  })

  describe('no personal fields stored', () => {
    it('holds only the imported metadata', async () => {
      const { rows } = await t.pool.query(
        `select column_name from information_schema.columns where table_schema = $1 and table_name = 'appeals'
         order by ordinal_position`,
        [t.schema],
      )
      expect(rows.map((r) => r.column_name)).toEqual([
        'id',
        'docnet_id',
        'reg_number',
        'reg_date',
        'state',
        'modified_at',
        'imported_at',
        'file_content_type',
        'file_size',
        'file_md5',
        'file_revision',
      ])
    })
  })

  describe('file contents stored once per MD5', () => {
    it('holds a scan shared by two appeals once', async () => {
      const md5 = 'b'.repeat(32)
      await t.store.saveAppeals([
        appeal(1, '2026-12-20T10:00:00Z', { file: scan(md5) }),
        appeal(2, '2026-12-20T10:00:01Z', { file: scan(md5) }),
      ])
      await t.store.storeFile(scan(md5), Buffer.from('pdf'))
      await t.store.storeFile(scan(md5), Buffer.from('pdf'))

      expect(await rowCount(t, 'files')).toBe(1)
      expect((await t.store.file(md5))?.content.toString()).toBe('pdf')
    })
  })

  describe('appeals by DocNet IDs', () => {
    it('returns the stored ones among the IDs, with their fields', async () => {
      await t.store.saveAppeals([
        appeal(7, '2026-12-20T10:00:00Z', { file: null }),
        appeal(2 ** 40, '2026-12-20T10:00:05Z'),
        appeal(5, '2026-12-20T10:00:05Z'),
      ])

      const found = await t.store.appealsByDocnetIds([7, 2 ** 40, 99])

      expect(found.map((a) => a.docnetId).sort((a, b) => a - b)).toEqual([7, 2 ** 40])
      expect(found.find((a) => a.docnetId === 7)).toMatchObject({ file: null, state: 'ONCONSIDERATION' })
      expect(found.find((a) => a.docnetId === 2 ** 40)).toMatchObject({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        modifiedAt: new Date('2026-12-20T10:00:05Z'),
        file: scan('a'.repeat(32)),
      })
    })

    it('returns nothing for no IDs', async () => {
      expect(await t.store.appealsByDocnetIds([])).toEqual([])
    })
  })

  describe('schema created from the entities', () => {
    it('creates the tables in a fresh database', async () => {
      const { rows } = await t.pool.query(
        `select table_name from information_schema.tables where table_schema = $1 order by 1`,
        [t.schema],
      )
      expect(rows.map((r) => r.table_name)).toEqual(['appeals', 'files'])
    })

    it('keeps stored appeals when the schema is created again', async () => {
      await t.store.saveAppeals([appeal(1, '2026-12-20T10:00:00Z')])
      await t.store.ensureSchema()
      expect(await rowCount(t, 'appeals')).toBe(1)
    })
  })
})

async function rowCount(t: TestDb, table: string): Promise<number> {
  return Number((await t.pool.query(`select count(*) from ${t.schema}.${table}`)).rows[0].count)
}
