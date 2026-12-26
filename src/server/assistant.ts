import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { convertToModelMessages, jsonSchema, stepCountIs, streamText, tool, type ToolSet, type UIMessage } from 'ai'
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
 * Instructions for the model. Its tools read Suplika's database, which holds test data during development: the team
 * decided it may be sent to the model (design.md, Assistant).
 */
function system(today: string): string {
  return `Ти — асистент Супліки, застосунку, у якому відділ роботи зі зверненнями громадян опрацьовує звернення з Megapolis.DocNet: імпортує звернення, громадян і виконавців, переглядає скани, призначає зверненням громадян.
Сьогодні ${today}.
Відповідай українською, коротко й по суті.
Користувач пише, дивлячись на сторінку Супліки. Коли питання стосується того, що відкрито («це звернення», «цей громадянин», «ці результати», «тут»), спершу виклич get_current_page, а потім потрібні інструменти за ID звідти.
Ти маєш інструменти для читання бази Супліки: пошук і перегляд звернень, громадян і виконавців, підсумки по зверненнях. Щоб відповісти про дані, викликай їх, а не вгадуй; якщо нічого не знайдено, так і скажи. Називай звернення за реєстраційним номером, а людей за ПІБ.
Текст документа звернення читай через read_appeal_document. Розпізнати документ (recognize_appeal_document) можна лише на прохання користувача або коли тексту ще немає, а він потрібен; якщо користувач каже, на чому зосередитися чи в якій формі видати текст, передай це в instructions його словами.
Супліка лише показує дані DocNet; змінюються вони в DocNet. Розписати звернення (кому доручити, з якою роллю, текст і термін) можна через create_resolution_in_docnet: спершу запропонуй проєкт резолюції словами, зважаючи на навантаження виконавців (openAppealCount у search_executors) і на те, хто виконував попередні звернення цього громадянина, узгодь його з користувачем, і лише тоді виклич інструмент. Користувач побачить картку й сам підтвердить надсилання; без підтвердження нічого не записується. Після запису проєкт з'явиться в Супліці як «Проєкт» DocNet; підписує його керівник у DocNet. Якщо інструмента create_resolution_in_docnet немає, запис у DocNet вимкнено.
Класифікація звернення — група питань, питання й «Короткий зміст», що починається з підпитання; поточну показує get_appeal. Щоб перевірити або запропонувати її, прочитай текст звернення (recognize_appeal_document, якщо тексту ще немає) і класифікатор (get_question_classifier), порівняй і поясни, що підходить і чому. Змінити її в DocNet можна через set_appeal_classification_in_docnet, так само лише після згоди користувача: він підтвердить картку в чаті.
Якщо у звернення немає громадянина або його треба перевірити: прочитай ПІБ у тексті звернення, знайди збіги за find_citizens_in_docnet і запропонуй кілька найімовірніших, пояснивши, чим вони збігаються (адреса, дата народження, кількість звернень). Щойно користувач вибрав громадянина, перевір його попередні звернення за get_citizen_appeals_in_docnet і, якщо вони є, одразу скажи, скільки їх і про що, і запропонуй доручити нове звернення тому, хто виконував останнє (з його навантаженням). Потім запропонуй вказати громадянина в DocNet (set_appeal_citizen_in_docnet); категорію й соціальний стан (get_citizen_options) змінюй, лише якщо текст звернення прямо каже інше, ніж реєстр. Якщо звернення ще не зареєстроване (стан NEW), а громадянина, групу питань, основне питання й короткий зміст вказано, запропонуй зареєструвати його (register_appeal_in_docnet). Після реєстрації запропонуй проєкт резолюції тому виконавцю; створити його можна, лише коли звернення зареєстроване й на розгляді.
Якщо потрібні пояснення постачальника (оператора), на якого скаржиться громадянин, підготуй запит до нього: визнач постачальника з тексту звернення (назва, ЄДРПОУ, номер телефону чи послуга), знайди його через find_providers, назви користувачеві, кого знайшов і чому, і відкрий проєкт запиту (open_provider_request). Текст запиту — стандартний текст відділу; правити його користувач може на сторінці, що відкриється. Створити запит у DocNet можна двома шляхами: користувач на тій сторінці кнопкою «Створити в DocNet» (якщо лист треба правити), або ти — create_provider_request_in_docnet зі стандартним текстом, після підтвердження в чаті. Це непідписаний вихідний документ, який виконавець надсилає на підпис у DocNet. Запити, що вже є до звернення, показує get_appeal.
Інших даних у DocNet ти змінювати не можеш. Якщо просять щось інше змінити, поясни, що це робиться в DocNet.`
}

/**
 * The parts the model is shown. The previews' guessed tool calls (dynamic-tool parts) are left out: the model never
 * made them, and Gemini rejects calls without the signature it gives its own.
 */
function forModel(messages: UIMessage[]): UIMessage[] {
  return messages
    .map((m) => ({ ...m, parts: m.parts.filter((p) => p.type !== 'dynamic-tool') }))
    .filter((m) => m.parts.length > 0)
}

/** The page the user has open, as the chat sent it: a JSON object of at most a few kilobytes, or undefined. */
function pageContext(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return JSON.stringify(value).length <= 8_000 ? (value as Record<string, unknown>) : undefined
}

/** A tool that tells the model which page the user has open when they send their message. */
function currentPageTool(context: Record<string, unknown> | undefined) {
  return tool({
    description:
      'Яку сторінку Супліки користувач зараз бачить: адресу, вид сторінки, ID відкритого звернення, громадянина чи виконавця, пошук і фільтри списку. Викликай, коли питання стосується відкритого («це», «цей», «тут», «ці результати»).',
    inputSchema: jsonSchema<Record<string, never>>({ type: 'object', properties: {}, additionalProperties: false }),
    execute: async () => context ?? { error: 'Чат не надіслав, яку сторінку відкрито' },
  })
}

/**
 * The assistant's routes under /api.
 *
 *   - GET /assistant says which model answers, or none, and gives the latest conversation, so the chat survives a
 *     reload.
 *   - POST /assistant streams the model's reply to a conversation, calling the given tools as it needs, in the AI SDK's UI message stream format, which
 *     useChat reads, and saves the conversation with the reply once it is complete. Without config, it answers 503
 *     and the chat keeps its previews, which are not saved.
 */
export function assistantRoutes(
  config: AssistantConfig | undefined,
  store: AssistantStore,
  tools: ToolSet,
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
    const context = pageContext((body as { context?: unknown }).context)

    try {
      // Saved before the reply too, so a question survives a reply that fails.
      await store.saveAssistantChat(id, messages)
      const result = streamText({
        model: google(config.model),
        system: system(new Date().toISOString().slice(0, 10)),
        tools: { ...tools, get_current_page: currentPageTool(context) },
        stopWhen: stepCountIs(8),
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
