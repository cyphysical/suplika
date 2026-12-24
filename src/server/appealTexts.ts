import express from 'express'
import { IntegrityError, NotFoundError } from '../docnet/index.js'
import { errorMessage } from './errors.js'
import type { Ocr } from './ocr.js'
import { scanRequest, type ScanRequest, type Scans } from './scans.js'
import type { Store } from './store.js'

/** An appeal's text could not be read; status is the HTTP status to answer with, message is for the screen. */
export class AppealTextError extends Error {
  constructor(
    readonly status: 404 | 502,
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
  correctedAt: Date | null
}

/**
 * The text of appeals' main documents: read once per file and OCR model, then stored. The scan is downloaded from
 * DocNet first if it is not stored yet; simultaneous requests for one file share one reading.
 */
export class AppealTexts {
  readonly #store: Store
  readonly #scans: Scans
  readonly #ocr: Ocr
  readonly #log: (message: string) => void
  readonly #reading = new Map<string, Promise<Omit<AppealText, 'correctedAt'>>>()

  constructor(store: Store, scans: Scans, ocr: Ocr, log: (message: string) => void) {
    this.#store = store
    this.#scans = scans
    this.#ocr = ocr
    this.#log = log
  }

  /** Returns the text of the appeal with the given Suplika ID. Throws AppealTextError when it cannot. */
  async text(appealId: string): Promise<AppealText> {
    const request = await this.#request(appealId)
    const [read, corrected] = await Promise.all([
      this.#recognized(request),
      this.#store.correctedText(request.file.md5),
    ])
    return corrected
      ? { ...read, text: corrected.text, correctedAt: corrected.correctedAt }
      : { ...read, correctedAt: null }
  }

  /**
   * Saves a person's correction of the appeal's text, kept for its document whichever model reads it; with text null,
   * removes the correction, so the model's reading shows again. Returns the text as it is now.
   */
  async correct(appealId: string, text: string | null): Promise<AppealText> {
    const request = await this.#request(appealId)
    await this.#store.saveCorrectedText(request.file.md5, text ?? undefined)
    return this.text(appealId)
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

  /** The model's reading of the document, stored or read now. */
  async #recognized(request: ScanRequest): Promise<Omit<AppealText, 'correctedAt'>> {
    const md5 = request.file.md5
    const model = this.#ocr.model
    const stored = await this.#store.ocrText(md5, model)
    if (stored !== undefined) {
      return { ...stored, model }
    }

    const key = `${md5} ${model}`
    let reading = this.#reading.get(key)
    if (reading === undefined) {
      reading = this.#read(request).finally(() => this.#reading.delete(key))
      this.#reading.set(key, reading)
    }
    return reading
  }

  async #read(request: ScanRequest): Promise<Omit<AppealText, 'correctedAt'>> {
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
      text = await this.#ocr.recognize(scan, AbortSignal.timeout(180_000))
    } catch (err) {
      this.#log(`ocr: appeal ${request.appealId} with ${this.#ocr.model}: ${errorMessage(err)}`)
      throw new AppealTextError(502, `Модель ${this.#ocr.model} не розпізнала документ: ${errorMessage(err)}`)
    }

    const recognizedAt = new Date()
    await this.#store.saveOcrText(request.file.md5, this.#ocr.model, text, recognizedAt)
    this.#log(
      `ocr: appeal ${request.appealId} read by ${this.#ocr.model} in ${Date.now() - started} ms, ${text.length} characters`,
    )
    return { text, model: this.#ocr.model, recognizedAt }
  }
}

/**
 * Serves an appeal's text at GET /appeals/:id/text as { text, model, recognizedAt, correctedAt }, reading it first if
 * it has not been read, and saves a correction with PUT /appeals/:id/text { text }, or removes it with { text: null }. Errors are plain Ukrainian text: 404 when there is no such appeal or document, 502 when DocNet or the model
 * fails, and 503 when no OCR model is configured.
 */
export function appealTextRoutes(texts: AppealTexts | undefined): express.Router {
  const router = express.Router()
  router.get('/appeals/:id/text', async (req, res, next) => {
    const fail = (status: number, message: string) => res.status(status).type('text/plain').send(message)
    if (texts === undefined) {
      fail(503, 'OCR не налаштовано: задайте GEMINI_API_KEY')
      return
    }
    try {
      res.json(await texts.text(req.params.id))
    } catch (err) {
      if (err instanceof AppealTextError) {
        fail(err.status, err.message)
        return
      }
      next(err)
    }
  })

  router.put('/appeals/:id/text', express.json({ limit: '2mb' }), async (req, res, next) => {
    const fail = (status: number, message: string) => res.status(status).type('text/plain').send(message)
    if (texts === undefined) {
      fail(503, 'OCR не налаштовано: задайте GEMINI_API_KEY')
      return
    }
    const text = (req.body as { text?: unknown } | undefined)?.text
    if (text !== null && typeof text !== 'string') {
      fail(400, 'Очікується { text: "…" } або { text: null }, щоб повернути розпізнаний текст')
      return
    }
    try {
      res.json(await texts.correct(req.params.id, text))
    } catch (err) {
      if (err instanceof AppealTextError) {
        fail(err.status, err.message)
        return
      }
      next(err)
    }
  })
  return router
}
