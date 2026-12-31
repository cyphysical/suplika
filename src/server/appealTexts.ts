import express from 'express'
import { IntegrityError, NotFoundError } from '../docnet/index.js'
import { errorMessage } from './errors.js'
import type { Ocr } from './ocr.js'
import { scanRequest, type ScanRequest, type Scans } from './scans.js'
import type { Store } from './store.js'

/** An appeal's text could not be read; status is the HTTP status to answer with, message is for the screen. */
export class AppealTextError extends Error {
  constructor(
    readonly status: 404 | 409 | 502,
    message: string,
  ) {
    super(message)
  }
}

/**
 * The text of an appeal's main document: as corrected in Suplika if someone corrected it, else as the model read it;
 * which model read it when; and when it was corrected, or null.
 */
export interface AppealText {
  text: string
  model: string
  recognizedAt: Date
  /** What the person asked the model for, or null for the whole text. */
  instructions: string | null
  correctedAt: Date | null
}

/**
 * The text of appeals' main documents, read only when someone asks, optionally by their instructions, and stored per
 * file and OCR model. The scan is downloaded from DocNet first if it is not stored yet; simultaneous readings of one
 * file share one.
 */
export class AppealTexts {
  readonly #store: Store
  readonly #scans: Scans
  readonly #ocr: Ocr
  readonly #log: (message: string) => void
  readonly #reading = new Map<string, Promise<void>>()

  constructor(store: Store, scans: Scans, ocr: Ocr, log: (message: string) => void) {
    this.#store = store
    this.#scans = scans
    this.#ocr = ocr
    this.#log = log
  }

  /**
   * Returns the stored text of the appeal with the given Suplika ID, or null when it has not been read. Reads nothing.
   * Throws AppealTextError when the appeal or its document is missing.
   */
  async text(appealId: string): Promise<AppealText | null> {
    const request = await this.#request(appealId)
    const [read, corrected] = await Promise.all([
      this.#store.ocrText(request.file.md5, this.#ocr.model),
      this.#store.correctedText(request.file.md5),
    ])
    if (read === undefined) return null
    const text = { ...read, model: this.#ocr.model }
    return corrected
      ? { ...text, text: corrected.text, correctedAt: corrected.correctedAt }
      : { ...text, correctedAt: null }
  }

  /**
   * Reads the appeal's document now, by the person's instructions if any, and stores the reading in place of the last
   * one. A person's correction would hide the new reading, so it is removed when replace is set and refused otherwise.
   */
  async recognize(appealId: string, instructions: string | undefined, replace: boolean): Promise<AppealText> {
    const request = await this.#request(appealId)
    if (!replace && (await this.#store.correctedText(request.file.md5)) !== undefined) {
      throw new AppealTextError(
        409,
        'Текст цього документа виправила людина; розпізнати заново, замінивши виправлення, можна на сторінці звернення',
      )
    }

    // The same reading asked twice at once is done once.
    const key = [request.file.md5, this.#ocr.model, instructions?.trim() ?? ''].join('\n')
    let reading = this.#reading.get(key)
    if (reading === undefined) {
      reading = this.#read(request, instructions?.trim() || null).finally(() => this.#reading.delete(key))
      this.#reading.set(key, reading)
    }
    await reading
    await this.#store.saveCorrectedText(request.file.md5, undefined)
    return (await this.text(appealId))!
  }

  /**
   * Saves a person's correction of the appeal's text, kept for its document whichever model reads it; with text null,
   * removes the correction, so the model's reading shows again. Returns the text as it is now.
   */
  async correct(appealId: string, text: string | null): Promise<AppealText> {
    const request = await this.#request(appealId)
    if ((await this.#store.ocrText(request.file.md5, this.#ocr.model)) === undefined) {
      throw new AppealTextError(404, 'Текст ще не розпізнано')
    }
    await this.#store.saveCorrectedText(request.file.md5, text ?? undefined)
    return (await this.text(appealId))!
  }

  async #request(appealId: string): Promise<ScanRequest> {
    const appeal = await this.#store.appeal(appealId)
    if (appeal === undefined) {
      throw new AppealTextError(404, 'Звернення не знайдено')
    }
    const request = scanRequest(appeal)
    if (request === undefined) {
      throw new AppealTextError(404, 'У звернення немає основного документа')
    }
    return request
  }

  async #read(request: ScanRequest, instructions: string | null): Promise<void> {
    let scan
    try {
      scan = await this.#scans.scan(request)
    } catch (err) {
      if (err instanceof NotFoundError) throw new AppealTextError(404, 'Скану немає в DocNet')
      if (err instanceof IntegrityError) {
        throw new AppealTextError(502, 'Скан, отриманий з DocNet, не збігається з його метаданими')
      }
      throw new AppealTextError(502, `Не вдалося завантажити скан з DocNet: ${errorMessage(err)}`)
    }

    const started = Date.now()
    let text
    try {
      text = await this.#ocr.recognize(scan, {
        instructions: instructions ?? undefined,
        signal: AbortSignal.timeout(180_000),
      })
    } catch (err) {
      this.#log(`ocr: appeal ${request.appealId} with ${this.#ocr.model}: ${errorMessage(err)}`)
      throw new AppealTextError(502, `Модель ${this.#ocr.model} не розпізнала документ: ${errorMessage(err)}`)
    }

    const recognizedAt = new Date()
    await this.#store.saveOcrText(request.file.md5, this.#ocr.model, text, recognizedAt, instructions)
    this.#log(
      `ocr: appeal ${request.appealId} read by ${this.#ocr.model} in ${Date.now() - started} ms, ` +
        `${text.length} characters${instructions ? ', with instructions' : ''}`,
    )
  }
}

/**
 * Serves an appeal's stored text at GET /appeals/:id/text as { text, model, recognizedAt, instructions, correctedAt },
 * or null when it has not been read; reads it at POST /appeals/:id/text/recognize { instructions?, replace? }; saves a
 * correction with PUT /appeals/:id/text { text }, or removes it with { text: null }. Errors are plain Ukrainian text:
 * 404 when there is no such appeal or document, 409 when a reading would hide a correction, 502 when DocNet or the
 * model fails, and 503 when no OCR model is configured.
 */
export function appealTextRoutes(texts: AppealTexts | undefined): express.Router {
  const router = express.Router()
  const handle =
    (run: (texts: AppealTexts, req: express.Request) => Promise<unknown>): express.RequestHandler =>
    async (req, res, next) => {
      const fail = (status: number, message: string) => res.status(status).type('text/plain').send(message)
      if (texts === undefined) {
        fail(503, 'OCR не налаштовано: задайте OPENROUTER_API_KEY або GEMINI_API_KEY')
        return
      }
      try {
        res.json(await run(texts, req))
      } catch (err) {
        if (err instanceof AppealTextError) {
          fail(err.status, err.message)
          return
        }
        if (err instanceof BadRequest) {
          fail(400, err.message)
          return
        }
        next(err)
      }
    }

  router.get(
    '/appeals/:id/text',
    handle((t, req) => t.text(String(req.params.id))),
  )
  router.post(
    '/appeals/:id/text/recognize',
    express.json(),
    handle((t, req) => {
      const body = (req.body ?? {}) as { instructions?: unknown; replace?: unknown }
      if (body.instructions !== undefined && typeof body.instructions !== 'string') {
        throw new BadRequest('instructions має бути рядком')
      }
      return t.recognize(String(req.params.id), body.instructions, body.replace === true)
    }),
  )
  router.put(
    '/appeals/:id/text',
    express.json({ limit: '2mb' }),
    handle((t, req) => {
      const text = (req.body as { text?: unknown } | undefined)?.text
      if (text !== null && typeof text !== 'string') {
        throw new BadRequest('Очікується { text: "…" } або { text: null }, щоб повернути розпізнаний текст')
      }
      return t.correct(String(req.params.id), text)
    }),
  )
  return router
}

class BadRequest extends Error {}
