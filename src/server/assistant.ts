import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { convertToModelMessages, streamText, type UIMessage } from 'ai'
import express from 'express'
import { errorMessage } from './errors.js'

/** What the assistant needs: Gemini's API key and model. */
export interface AssistantConfig {
  apiKey: string
  model: string
}

/** Where the assistant keeps its conversations. The server's Store implements it. */
export interface AssistantStore {
  latestAssistantChat(): Promise<{ id: string; messages: UIMessage[] } | undefined>
  saveAssistantChat(id: string, messages: UIMessage[]): Promise<void>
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
 * The parts the model is shown. Tool calls are left out: the model has no tools, and the ones in a conversation are
 * the previews' guesses, which Gemini would reject without the signature it gives its own calls.
 */
function forModel(messages: UIMessage[]): UIMessage[] {
  return messages
    .map((m) => ({ ...m, parts: m.parts.filter((p) => p.type !== 'dynamic-tool' && !p.type.startsWith('tool-')) }))
    .filter((m) => m.parts.length > 0)
}

/**
 * The assistant's routes under /api.
 *
 *   - GET /assistant says which model answers, or none, and gives the latest conversation, so the chat survives a
 *     reload.
 *   - POST /assistant streams the model's reply to a conversation in the AI SDK's UI message stream format, which
 *     useChat reads, and saves the conversation with the reply once it is complete. Without config, it answers 503
 *     and the chat keeps its previews, which are not saved.
 */
export function assistantRoutes(
  config: AssistantConfig | undefined,
  store: AssistantStore,
  log: (message: string) => void,
): express.Router {
  const router = express.Router()
  const google = config && createGoogleGenerativeAI({ apiKey: config.apiKey })

  router.get('/assistant', async (_req, res, next) => {
    try {
      res.json({ model: config?.model ?? null, chat: config ? ((await store.latestAssistantChat()) ?? null) : null })
    } catch (err) {
      next(err)
    }
  })

  router.post('/assistant', express.json({ limit: '5mb' }), async (req, res) => {
    if (config === undefined || google === undefined) {
      res.status(503).type('text/plain').send('Модель асистента не налаштовано: задайте GEMINI_API_KEY')
      return
    }

    const body = req.body as { id?: unknown; messages?: unknown } | undefined
    if (typeof body?.id !== 'string' || body.id === '' || !Array.isArray(body.messages)) {
      res.status(400).type('text/plain').send('Очікується { id, messages: [...] }')
      return
    }
    const id = body.id
    const messages = body.messages as UIMessage[]

    try {
      // Saved before the reply too, so a question survives a reply that fails.
      await store.saveAssistantChat(id, messages)
      const result = streamText({
        model: google(config.model),
        system,
        messages: await convertToModelMessages(forModel(messages)),
        abortSignal: AbortSignal.timeout(120_000),
        onError: ({ error }) => log(`assistant: ${errorMessage(error)}`),
      })
      result.pipeUIMessageStreamToResponse(res, {
        originalMessages: messages,
        onFinish: async ({ messages: all }) => {
          try {
            await store.saveAssistantChat(id, all)
          } catch (err) {
            log(`assistant: saving chat ${id}: ${errorMessage(err)}`)
          }
        },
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
