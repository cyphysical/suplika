/**
 * Suplika's server: Remult's API at /api, appeals' scans at /api/appeals/:id/scan, and the built front end at /.
 *
 * Settings come from the environment (see readSettings): DOCNET_BASE_URL, DOCNET_USER, DOCNET_INSECURE (1 to accept
 * the test server's self-signed certificate), SUPLIKA_DATABASE_URL, SUPLIKA_ADDR and SUPLIKA_SYNC_PAGE_SIZE, and
 * optionally SUPLIKA_SYNC_LOOKBACK_DAYS (30) and SUPLIKA_SYNC_OVERLAP_SECONDS (300). The look-back applies only to the
 * first sync into an empty store; to sync a longer period, empty the store and set a longer look-back.
 *
 * The server has no authentication and serves scans holding personal data, so listen on a loopback address only. On
 * Ctrl-C it stops serving, aborts a running sync and waits for it to end.
 */
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { SqlDatabase } from 'remult'
import { PostgresDataProvider } from 'remult/postgres'
import { DocnetClient } from '../docnet/index.js'
import { SyncController } from '../shared/SyncController.js'
import { createApp } from './app.js'
import { docnetFetch } from './docnetFetch.js'
import { scanRoutes } from './scanRoute.js'
import { isLoopback, readSettings } from './settings.js'
import { Store } from './store.js'
import { sync } from './sync.js'
import { SyncService } from './syncService.js'

const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`)

async function main(): Promise<void> {
  const s = readSettings(process.env)
  log(
    `settings: DocNet ${s.docnetInsecure ? 'without certificate checks' : 'with certificate checks'}, ` +
      `listening on ${s.host}:${s.port}, sync page size ${s.syncPageSize}, look-back ${s.syncLookbackDays} days, ` +
      `overlap ${s.syncOverlapSeconds} s`,
  )
  if (!isLoopback(s.host)) {
    log(`warning: ${s.host} is not a loopback address; the server has no authentication and serves citizens' scans`)
  }

  const pool = new pg.Pool({ connectionString: s.databaseUrl })
  const db = new SqlDatabase(new PostgresDataProvider(pool))
  const store = new Store(db)
  await store.ensureSchema()

  // The largest scans are tens of MB.
  const fetch = docnetFetch({ insecure: s.docnetInsecure, timeoutMs: 120_000 })
  const client = new DocnetClient({ baseUrl: s.docnetBaseUrl, user: s.docnetUser, fetch })
  const service = new SyncService(
    (signal) =>
      sync(client, store, {
        pageSize: s.syncPageSize,
        lookbackMs: s.syncLookbackDays * 24 * 60 * 60 * 1000,
        overlapMs: s.syncOverlapSeconds * 1000,
        log,
        signal,
        now: () => new Date(),
      }),
    log,
  )
  SyncController.service = service

  const clientDir = path.resolve(import.meta.dirname, '../client')
  const app = createApp({
    db,
    controllers: [SyncController],
    routes: scanRoutes(store),
    clientDir: fs.existsSync(path.join(clientDir, 'index.html')) ? clientDir : undefined,
  })

  const server = app.listen(s.port, s.host)
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  log(`serving at http://${s.host}:${s.port}/`)

  let stopping = false
  const stop = async (signal: string) => {
    if (stopping) return
    stopping = true
    log(`${signal}: stopping`)
    const closed = new Promise<void>((resolve) => server.close(() => resolve()))
    server.closeAllConnections()
    await service.stop()
    await closed
    await pool.end()
    log('stopped')
  }

  process.once('SIGINT', () => void stop('SIGINT'))
  process.once('SIGTERM', () => void stop('SIGTERM'))
}

main().catch((err: unknown) => {
  console.error(`suplika: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
})
