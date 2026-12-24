import express from 'express'
import type { ClassType, DataProvider } from 'remult'
import { remultApi } from 'remult/remult-express'
import { entities } from './store.js'

/** Everything the HTTP app needs. All fields are required unless marked otherwise. */
export interface AppConfig {
  /** The database the entities live in. The caller creates the schema before serving. */
  db: DataProvider
  /** Remult controllers to expose, such as the import controller. */
  controllers: ClassType<unknown>[]
  /** Extra routes under /api, mounted before Remult's. */
  routes?: express.Router[]
  /** The built front end to serve at /, with index.html for every other path; none in development. */
  clientDir?: string
}

/** Returns the Express app: Remult's API under /api, the given routes, and the built front end. */
export function createApp(config: AppConfig): express.Express {
  const app = express()
  app.disable('x-powered-by')

  for (const routes of config.routes ?? []) {
    app.use('/api', routes)
  }

  app.use(
    remultApi({
      entities,
      controllers: config.controllers,
      dataProvider: config.db,
      // The server creates the schema itself before it listens; see Store.ensureSchema.
      ensureSchema: false,
      logApiEndPoints: false,
    }),
  )

  if (config.clientDir) {
    const dir = config.clientDir
    app.use(express.static(dir))
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile('index.html', { root: dir }))
  }

  return app
}
