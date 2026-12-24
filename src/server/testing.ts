import { randomBytes } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import type express from 'express'
import pg from 'pg'
import { SqlDatabase } from 'remult'
import { PostgresDataProvider } from 'remult/postgres'
import { Store } from './store.js'

/** The database integration tests use, from SUPLIKA_DATABASE_URL; empty when they should be skipped. */
export const testDatabaseUrl = process.env.SUPLIKA_DATABASE_URL ?? ''

/** A temporary PostgreSQL schema with the store's tables, dropped by close. */
export interface TestDb {
  /** The schema's name, for queries through pool, which must name it. */
  schema: string
  pool: pg.Pool
  db: SqlDatabase
  store: Store
  close(): Promise<void>
}

/** Creates a schema with a random name in the test database, and the store's tables in it. */
export async function tempSchema(): Promise<TestDb> {
  const schema = `test_${randomBytes(6).toString('hex')}`
  const pool = new pg.Pool({ connectionString: testDatabaseUrl })
  await pool.query(`create schema ${schema}`)
  const db = new SqlDatabase(new PostgresDataProvider(pool, { schema }))
  const store = new Store(db)
  await store.ensureSchema()

  return {
    schema,
    pool,
    db,
    store,
    async close() {
      await pool.query(`drop schema ${schema} cascade`)
      await pool.end()
    },
  }
}

/** Serves app on a random loopback port and returns its base URL and a function that stops it. */
export async function serve(app: express.Express): Promise<{ url: string; close(): Promise<void> }> {
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const { port } = server.address() as AddressInfo

  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  }
}
