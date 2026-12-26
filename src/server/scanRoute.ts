import express from 'express'
import { IntegrityError, NotFoundError } from '../docnet/index.js'
import { errorMessage } from './errors.js'
import { scanRequest, type Scans } from './scans.js'
import type { Store } from './store.js'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * Serves an appeal's scan at GET /appeals/:id/scan, by Suplika's ID, with its stored content type, to show in the
 * page; a scan not stored yet is downloaded from DocNet first. There is no file name: original names, which can hold
 * personal data, are not stored. Errors are plain Ukrainian text for the screen: 404 when there is no such appeal, it
 * has no document or DocNet does not have the file, including for anything that is not a UUID, such as a DocNet ID;
 * 502 when the file does not match or DocNet fails.
 */
export function scanRoutes(store: Store, scans: Scans): express.Router {
  const router = express.Router()

  router.get('/appeals/:id/scan', async (req, res, next) => {
    const fail = (status: number, message: string) => res.status(status).type('text/plain').send(message)
    try {
      const id = req.params.id
      const appeal = uuid.test(id) ? await store.appeal(id) : undefined
      if (appeal === undefined) {
        fail(404, 'Звернення не знайдено')
        return
      }

      const request = scanRequest(appeal)
      if (request === undefined) {
        fail(404, 'У звернення немає основного документа')
        return
      }

      let file
      try {
        file = await scans.scan(request)
      } catch (err) {
        if (err instanceof NotFoundError) {
          fail(404, 'Скану немає в DocNet')
        } else if (err instanceof IntegrityError) {
          fail(502, 'Скан, отриманий з DocNet, не збігається з його метаданими')
        } else {
          fail(502, `Не вдалося завантажити скан з DocNet: ${errorMessage(err)}`)
        }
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

/**
 * Serves a request's letter at GET /requests/:id/letter, by Suplika's ID, straight from DocNet, which stores it as PDF;
 * nothing is kept. 404 when there is no such request or DocNet has no file; 502 when DocNet fails.
 */
export function requestLetterRoutes(
  store: Store,
  src: { requestLetter(id: number): Promise<ReadableStream<Uint8Array>> },
): express.Router {
  const router = express.Router()
  router.get('/requests/:id/letter', async (req, res) => {
    const fail = (status: number, message: string) => res.status(status).type('text/plain').send(message)
    const docnetId = uuid.test(req.params.id) ? await store.requestDocnetId(req.params.id) : undefined
    if (docnetId === undefined) {
      fail(404, 'Запит не знайдено')
      return
    }
    let content: Buffer
    try {
      content = Buffer.from(await new Response(await src.requestLetter(docnetId)).arrayBuffer())
    } catch (err) {
      if (err instanceof NotFoundError) fail(404, 'Листа немає в DocNet')
      else fail(502, `Не вдалося завантажити лист з DocNet: ${errorMessage(err)}`)
      return
    }
    res
      .status(200)
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      .end(content)
  })
  return router
}
