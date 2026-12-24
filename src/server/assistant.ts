import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { convertToModelMessages, streamText, type UIMessage } from 'ai'
import express from 'express'
import { errorMessage } from './errors.js'

/** What the assistant needs: Gemini's API key and model. */
export interface AssistantConfig {
  apiKey: string
  model: string
}

/**
 * Instructions for the model. It has no tools and no access to Suplika's data yet: during development, real appeals
 * and citizens' data are not sent to external models (README, «Персональні дані»).
 */
const system = `Ти — асистент Супліки, застосунку, у якому відділ роботи зі зверненнями громадян опрацьовує звернення з Megapolis.DocNet: імпортує звернення, громадян і виконавців, переглядає скани, призначає зверненням громадян.
Відповідай українською, коротко й по суті.
Поки що ти не маєш доступу до даних Супліки й не можеш виконувати дії в ній: інструменти (пошук і імпорт звернень, пошук громадян, призначення громадянина) з'являться пізніше. Якщо просять щось знайти чи змінити, поясни, яку дію виконав би, і що зараз її треба зробити в інтерфейсі.
Не проси й не повторюй персональних даних громадян: ПІБ, адрес, телефонів, змісту звернень.`

/**
 * The assistant's routes under /api: GET /assistant says which model answers, or none; POST /assistant streams the
 * model's reply to a conversation in the AI SDK's UI message stream format, which useChat reads. Without config,
 * POST answers 503 and the chat keeps its previews.
 */
export function assistantRoutes(config: AssistantConfig | undefined, log: (message: string) => void): express.Router {
  const router = express.Router()
  const google = config && createGoogleGenerativeAI({ apiKey: config.apiKey })

  router.get('/assistant', (_req, res) => {
    res.json({ model: config?.model ?? null })
  })

  router.post('/assistant', express.json({ limit: '1mb' }), async (req, res) => {
    if (config === undefined || google === undefined) {
      res.status(503).type('text/plain').send('Модель асистента не налаштовано: задайте GEMINI_API_KEY')
      return
    }

    const messages = (req.body as { messages?: UIMessage[] } | undefined)?.messages
    if (!Array.isArray(messages)) {
      res.status(400).type('text/plain').send('Очікується { messages: [...] }')
      return
    }

    try {
      const result = streamText({
        model: google(config.model),
        system,
        messages: await convertToModelMessages(messages),
        abortSignal: AbortSignal.timeout(120_000),
        onError: ({ error }) => log(`assistant: ${errorMessage(error)}`),
      })
      result.pipeUIMessageStreamToResponse(res, {
        onError: (error) => `Модель не відповіла: ${errorMessage(error)}`,
      })
    } catch (err) {
      log(`assistant: ${errorMessage(err)}`)
      res
        .status(502)
        .type('text/plain')
        .send(`Модель не відповіла: ${errorMessage(err)}`)
    }
  })

  return router
}
