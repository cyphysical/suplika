import express from 'express'
import type { Store } from './store.js'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * Serves an appeal's stored scan at GET /appeals/:id/scan, by Suplika's ID, with its stored content type, to show in
 * the page. There is no file name: original names, which can hold personal data, are not stored. Answers 404 when
 * there is no such appeal or no stored scan, including for anything that is not a UUID, such as a DocNet ID.
 */
export function scanRoutes(store: Store): express.Router {
  const router = express.Router()

  router.get('/appeals/:id/scan', async (req, res, next) => {
    try {
      const id = req.params.id
      const appeal = uuid.test(id) ? await store.appeal(id) : undefined
      const file = appeal?.fileMd5 ? await store.file(appeal.fileMd5) : undefined
      if (file === undefined) {
        res.status(404).type('text/plain').send('Скан не знайдено')
        return
      }

      res
        .status(200)
        .set({
          'Content-Type': file.contentType,
          'Content-Length': String(file.content.length),
          'Content-Disposition': 'inline',
          // Scans hold personal data: keep them out of shared caches and off disk.
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        })
        .end(file.content)
    } catch (err) {
      next(err)
    }
  })

  return router
}
