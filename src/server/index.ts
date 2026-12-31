/**
 * Suplika's server: Remult's API at /api, appeals' scans at /api/appeals/:id/scan, and the built front end at /.
 *
 * Settings come from the environment (see readSettings): DOCNET_BASE_URL, DOCNET_USER, DOCNET_INSECURE (1 to accept
 * the test server's self-signed certificate), SUPLIKA_DATABASE_URL, SUPLIKA_ADDR and SUPLIKA_PAGE_SIZE (appeals per
 * DocNet request).
 *
 * The server has no authentication and serves scans holding personal data, so listen on a loopback address only.
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import pg from 'pg'
import { SqlDatabase } from 'remult'
import { PostgresDataProvider } from 'remult/postgres'
import { DocnetClient } from '../docnet/index.js'
import { AppealsController } from '../shared/AppealsController.js'
import { CitizensController } from '../shared/CitizensController.js'
import { DocnetController } from '../shared/DocnetController.js'
import { ExecutorsController } from '../shared/ExecutorsController.js'
import { QuestionsController } from '../shared/QuestionsController.js'
import { ProvidersController } from '../shared/ProvidersController.js'
import { ImportController } from '../shared/ImportController.js'
import { createApp } from './app.js'
import { docnetFetch, recordingFetch } from './docnetFetch.js'
import { CitizenImporter } from './citizenImporter.js'
import { ExecutorImporter } from './executorImporter.js'
import { QuestionImporter } from './questionImporter.js'
import { Importer } from './importer.js'
import { requestLetterRoutes, scanRoutes } from './scanRoute.js'
import { assistantRoutes } from './assistant.js'
import { assistantTools } from './assistantTools.js'
import { appealTextRoutes, AppealTexts } from './appealTexts.js'
import { modelOcr } from './ocr.js'
import { describeModel, languageModel, readsPdf } from './models.js'
import { Scans } from './scans.js'
import { isLoopback, readSettings } from './settings.js'
import { Store } from './store.js'
import { DocnetActions } from './docnetActions.js'
import { DocnetLookups } from './docnetLookups.js'
import { DocnetWriter } from '../docnet/docnetWriter.js'
import { letterRoutes, renderRequest } from './letters.js'
import { ProviderRequests } from './providerRequests.js'

const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`)

async function main(): Promise<void> {
  const s = readSettings(process.env)
  log(
    `settings: DocNet ${s.docnetInsecure ? 'without certificate checks' : 'with certificate checks'}, ` +
      `listening on ${s.host}:${s.port}, ${s.pageSize} appeals per DocNet request, ` +
      `assistant ${s.assistant ? describeModel(s.assistant) : 'off'}, OCR ${s.ocr ? describeModel(s.ocr) : 'off'}, ` +
      `writes to DocNet ${s.docnetWrites ? 'on confirmation' : 'off'}`,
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
  AppealsController.store = store
  // A search shows at most this many citizens; a longer name narrows it.
  CitizensController.importer = new CitizenImporter(client, store, { limit: 200, log })
  ExecutorsController.importer = new ExecutorImporter(client, store, { log })
  CitizensController.store = store
  CitizensController.lookups = new DocnetLookups(client, store)
  ExecutorsController.store = store
  QuestionsController.importer = new QuestionImporter(client, db, { log })
  const importer = new Importer(client, store, { pageSize: s.pageSize, log, now: () => new Date() })
  ImportController.importer = importer
  // Writes to DocNet happen only on a person's confirmation in the chat, and only when SUPLIKA_DOCNET_WRITES allows.
  const require = createRequire(import.meta.url)
  const fonts = {
    regular: require.resolve('@expo-google-fonts/tinos/400Regular/Tinos_400Regular.ttf'),
    bold: require.resolve('@expo-google-fonts/tinos/700Bold/Tinos_700Bold.ttf'),
  }
  const writesLog = path.resolve('docnet-writes.log.local')
  const actions = s.docnetWrites
    ? new DocnetActions(
        new DocnetWriter({
          baseUrl: s.docnetBaseUrl,
          user: s.docnetUser,
          // Every request the writer sends, and DocNet's answer, kept in a local file to compare with DocNet's forms.
          fetch: recordingFetch(fetch, (entry) => fs.appendFileSync(writesLog, entry + '\n')),
        }),
        store,
        importer,
        log,
        (letter) => renderRequest(letter, fonts),
      )
    : undefined
  DocnetController.actions = actions
  const scans = new Scans(client, store, log)
  // OCR is a hosted model in development; a model inside the regulator's infrastructure can replace it through the
  // Ocr interface (ocr.ts).
  const texts =
    s.ocr &&
    new AppealTexts(store, scans, modelOcr(languageModel(s.ocr), s.ocr.model, { pdfAsImages: !readsPdf(s.ocr) }), log)

  ProvidersController.api = new ProviderRequests(client, db, store, scans, log)

  const clientDir = path.resolve(import.meta.dirname, '../client')
  const app = createApp({
    db,
    controllers: [
      ImportController,
      AppealsController,
      CitizensController,
      ExecutorsController,
      QuestionsController,
      DocnetController,
      ProvidersController,
    ],
    routes: [
      scanRoutes(store, scans),
      requestLetterRoutes(store, client),
      appealTextRoutes(texts),
      letterRoutes(fonts),
      assistantRoutes(
        s.assistant && { model: languageModel(s.assistant), name: s.assistant.model },
        store,
        assistantTools(db, texts, actions, new DocnetLookups(client, store)),
        log,
      ),
    ],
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
