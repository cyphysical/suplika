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

  describe('appeals stored as synced', () => {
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
      await expect(
        t.store.saveAppeals([appeal(1, '2026-12-20T10:00:00Z'), appeal(2, 'not a date')]),
      ).rejects.toThrow()
      expect(await rowCount(t, 'appeals')).toBe(0)
    })
  })

  describe('no personal fields stored', () => {
    it('holds only the synced metadata', async () => {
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
        'synced_at',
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
      await t.store.saveAppeals([appeal(1, '2026-12-20T10:00:00Z', { file: scan(md5) }), appeal(2, '2026-12-20T10:00:01Z', { file: scan(md5) })])
      await t.store.storeFile(scan(md5), Buffer.from('pdf'))
      await t.store.storeFile(scan(md5), Buffer.from('pdf'))

      expect(await rowCount(t, 'files')).toBe(1)
      expect((await t.store.file(md5))?.content.toString()).toBe('pdf')
      expect(await t.store.pendingFiles(10, new Set())).toEqual([])
    })
  })

  describe('pending files', () => {
    it('lists an appeal whose scan was replaced until the new content is stored', async () => {
      await t.store.saveAppeals([appeal(1, '2026-12-20T10:00:00Z', { file: scan('a'.repeat(32)) })])
      await t.store.storeFile(scan('a'.repeat(32)), Buffer.from('old'))
      expect(await t.store.pendingFiles(10, new Set())).toEqual([])

      await t.store.saveAppeals([appeal(1, '2026-12-20T11:00:00Z', { file: scan('c'.repeat(32)) })])

      const pending = await t.store.pendingFiles(10, new Set())
      expect(pending).toHaveLength(1)
      expect(pending[0]).toMatchObject({ docnetId: 1, file: { md5: 'c'.repeat(32) } })

      await t.store.storeFile(scan('c'.repeat(32)), Buffer.from('new'))
      expect(await t.store.pendingFiles(10, new Set())).toEqual([])
    })

    it('lists the most recently modified first, leaving out excluded MD5s and appeals without a document', async () => {
      await t.store.saveAppeals([
        appeal(1, '2026-12-20T10:00:00Z', { file: scan('1'.repeat(32)) }),
        appeal(2, '2026-12-20T10:00:02Z', { file: scan('2'.repeat(32)) }),
        appeal(3, '2026-12-20T10:00:01Z', { file: scan('3'.repeat(32)) }),
        appeal(4, '2026-12-20T10:00:03Z', { file: null }),
      ])

      expect((await t.store.pendingFiles(10, new Set())).map((p) => p.docnetId)).toEqual([2, 3, 1])
      expect((await t.store.pendingFiles(10, new Set(['3'.repeat(32)]))).map((p) => p.docnetId)).toEqual([2, 1])
      expect((await t.store.pendingFiles(1, new Set())).map((p) => p.docnetId)).toEqual([2])
    })
  })

  describe('position of the newest stored appeal', () => {
    it('is the newest by modification time, then DocNet ID', async () => {
      await t.store.saveAppeals([
        appeal(7, '2026-12-20T10:00:00Z'),
        appeal(2 ** 40, '2026-12-20T10:00:05Z'),
        appeal(5, '2026-12-20T10:00:05Z'),
      ])

      expect(await t.store.position()).toEqual({ modifiedAt: new Date('2026-12-20T10:00:05Z'), docnetId: 2 ** 40 })
    })

    it('is undefined for an empty store', async () => {
      expect(await t.store.position()).toBeUndefined()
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
