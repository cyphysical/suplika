import express from 'express'
import { IntegrityError, NotFoundError } from '../docnet/index.js'
import { errorMessage } from './errors.js'
import type { Scans } from './scans.js'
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

      if (appeal.fileMd5 === null) {
        fail(404, 'У звернення немає основного документа')
        return
      }

      let file
      try {
        file = await scans.scan({
          appealId: appeal.id,
          docnetId: appeal.docnetId,
          file: {
            contentType: appeal.fileContentType ?? 'application/octet-stream',
            size: appeal.fileSize ?? 0,
            md5: appeal.fileMd5,
            revision: appeal.fileRevision ?? 0,
          },
        })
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
