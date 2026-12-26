import { jsonSchema, tool, type ToolSet } from 'ai'
import { Remult, type DataProvider, type EntityFilter } from 'remult'
import { Appeal } from '../shared/Appeal.js'
import { Citizen } from '../shared/Citizen.js'
import { Executor } from '../shared/Executor.js'
import { Provider } from '../shared/Provider.js'
import { Request } from '../shared/Request.js'
import { ProvidersController } from '../shared/ProvidersController.js'
import { Question, QuestionGroup } from '../shared/Question.js'
import { DocnetWriteError, execRoles, type ExecRole } from '../docnet/docnetWriter.js'
import { AppealTextError, type AppealText, type AppealTexts } from './appealTexts.js'
import type { DocnetActions, PlannedChange } from './docnetActions.js'
import type { DocnetLookups } from './docnetLookups.js'

/**
 * The text most of the department's resolution templates use (12 of 15, 2026-12-26), and their term: 14 calendar
 * days, a day less than the law's 15. Templates are not imported; the assistant writes other values on request.
 */
const defaultResolutionText = 'Прошу опрацювати встановленим порядком'
const defaultTermDays = 14

/** Today plus the default term, as YYYY-MM-DD in Kyiv. */
function defaultTerm(): string {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Kyiv' })
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + defaultTermDays)
  return d.toISOString().slice(0, 10)
}

/** The most rows one tool call returns, so a reply stays small enough for the model. */
const maxRows = 50

const limitSchema = {
  type: 'integer',
  minimum: 1,
  maximum: maxRows,
  description: `Скільки найбільше повернути, до ${maxRows}; типово 20`,
} as const

const rows = (limit: number | undefined) => Math.min(Math.max(limit ?? 20, 1), maxRows)

/** The day part of a date, as YYYY-MM-DD, or null. */
const day = (d: Date | null) => (d === null ? null : d.toISOString().slice(0, 10))

/** An appeal as the model sees it: Suplika's IDs, so it can open the citizen or executor, and readable fields. */
function appealView(a: Appeal) {
  return {
    id: a.id,
    regNumber: a.regNumber,
    regDate: day(a.regDate),
    state: a.state,
    type: a.appealType,
    citizenId: a.citizenId,
    citizen: a.citizenName,
    executorId: a.executorId,
    executor: a.executor,
    onConsiderationWith: a.consideredByName ?? a.consideredBy,
    executionTerm: a.executionTerm,
    questionGroup: a.questionGroupName,
    mainQuestion: a.questionName,
    questions: a.questionNames?.split('\n') ?? [],
    summary: a.summary,
    citizenCategory: a.citizenCategory,
    citizenSocialStatus: a.citizenSocialStatus,
    repeatMark: a.repeatMark,
    modifiedInDocNet: a.modifiedAt.toISOString(),
    hasScan: a.scanStored,
  }
}

function citizenView(c: Citizen) {
  return {
    id: c.id,
    fullName: c.fullName,
    birthDate: c.birthDate,
    gender: c.gender,
    address: c.address,
    region: c.region,
    district: c.district,
    locality: c.locality,
    phones: c.phones,
    emails: c.emails,
    appealCount: c.appealCount,
  }
}

function executorView(e: Executor) {
  return {
    id: e.id,
    fullName: e.fullName,
    positions: e.positions,
    appealCount: e.appealCount,
    // The workload: appeals not yet closed that they execute.
    openAppealCount: e.openAppealCount,
  }
}

/**
 * The assistant's tools: read-only queries over Suplika's database, run on the server, and, with texts, reading an
 * appeal's document. They change nothing; imports, assignments and deletions stay in the interface.
 */
/**
 * The assistant's tools. Reading tools run on their own; create_resolution_in_docnet writes to DocNet, so it runs only
 * once the person confirms it in the chat. Without actions, the assistant has no tool that writes.
 */
export function assistantTools(
  db: DataProvider,
  texts: AppealTexts | undefined,
  actions: DocnetActions | undefined,
  lookups: DocnetLookups,
): ToolSet {
  const remult = new Remult(db)
  const appeals = remult.repo(Appeal)
  const citizens = remult.repo(Citizen)
  const executors = remult.repo(Executor)
  const questionGroups = remult.repo(QuestionGroup)
  const questions = remult.repo(Question)

  /**
   * The approval step of a tool that changes DocNet: always asks the person, and first plans the change, so the card
   * shows what DocNet holds now and the write later refuses to overwrite anything changed since. A plan that fails
   * leaves the write to refuse.
   */
  const plan =
    <I extends { id: string }>(what: string, change: (input: I) => PlannedChange) =>
    async (input: I, { toolCallId }: { toolCallId: string }) => {
      if (actions) {
        await actions.plan(toolCallId, input.id, change(input)).catch((err: unknown) => {
          console.error(`assistant: planning ${what} ${toolCallId}: ${(err as Error).message}`)
        })
      }
      return true
    }

  return {
    search_appeals: tool({
      description:
        'Знайти звернення в Супліці. Усі умови необовʼязкові й поєднуються через «і». Повертає найновіші за зміною в DocNet спершу, і скільки всього знайдено.',
      inputSchema: jsonSchema<{
        regNumber?: string
        state?: string
        type?: string
        citizenId?: string
        executorId?: string
        registeredFrom?: string
        registeredTo?: string
        limit?: number
      }>({
        type: 'object',
        properties: {
          regNumber: { type: 'string', description: 'Частина реєстраційного номера' },
          state: { type: 'string', description: 'Частина назви стану, як-от «На виконанні»' },
          type: { type: 'string', description: 'Частина типу звернення' },
          citizenId: { type: 'string', description: 'ID громадянина в Супліці' },
          executorId: { type: 'string', description: 'ID виконавця в Супліці' },
          registeredFrom: { type: 'string', description: 'Зареєстровані від цієї дати, YYYY-MM-DD' },
          registeredTo: { type: 'string', description: 'Зареєстровані до цієї дати включно, YYYY-MM-DD' },
          limit: limitSchema,
        },
        additionalProperties: false,
      }),
      execute: async (q) => {
        const where: EntityFilter<Appeal> = {}
        if (q.regNumber) where.regNumber = { $contains: q.regNumber }
        if (q.state) where.state = { $contains: q.state }
        if (q.type) where.appealType = { $contains: q.type }
        if (q.citizenId) where.citizenId = q.citizenId
        if (q.executorId) where.executorId = q.executorId
        if (q.registeredFrom || q.registeredTo) {
          where.regDate = {
            ...(q.registeredFrom ? { $gte: new Date(`${q.registeredFrom}T00:00:00Z`) } : {}),
            ...(q.registeredTo ? { $lte: new Date(`${q.registeredTo}T23:59:59Z`) } : {}),
          }
        }
        const [found, total] = await Promise.all([appeals.find({ where, limit: rows(q.limit) }), appeals.count(where)])
        return { total, appeals: found.map(appealView) }
      },
    }),

    get_appeal: tool({
      description: 'Показати одне звернення за ID у Супліці або за точним реєстраційним номером.',
      inputSchema: jsonSchema<{ id?: string; regNumber?: string }>({
        type: 'object',
        properties: {
          id: { type: 'string', description: 'ID звернення в Супліці' },
          regNumber: { type: 'string', description: 'Точний реєстраційний номер' },
        },
        additionalProperties: false,
      }),
      execute: async ({ id, regNumber }) => {
        if (!id && !regNumber) return { error: 'Потрібен id або regNumber' }
        const found = await appeals.find({ where: id ? { id } : { regNumber }, limit: 5 })
        if (found.length === 0) return { error: 'Звернення не знайдено' }
        const requests = await new Remult(db)
          .repo(Request)
          .find({ where: { appealId: { $in: found.map((a) => a.id) } } })
        return {
          appeals: found.map((a) => ({
            ...appealView(a),
            requestsToProviders: requests
              .filter((r) => r.appealId === a.id)
              .map((r) => ({
                number: r.regNumber ?? r.draftNumber,
                state: r.state,
                addressee: r.addressee,
                createdAt: day(r.createdAt),
              })),
          })),
        }
      },
    }),

    search_citizens: tool({
      description:
        'Знайти громадян у Супліці. query шукає в ПІБ, адресі, телефонах і email. Повертає і скільки всього знайдено.',
      inputSchema: jsonSchema<{
        query?: string
        gender?: 'M' | 'F'
        region?: string
        locality?: string
        limit?: number
      }>({
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Частина ПІБ, адреси, телефону або email' },
          gender: { type: 'string', enum: ['M', 'F'], description: 'Стать: M — чоловіча, F — жіноча' },
          region: { type: 'string', description: 'Частина назви області' },
          locality: { type: 'string', description: 'Частина назви населеного пункту' },
          limit: limitSchema,
        },
        additionalProperties: false,
      }),
      execute: async (q) => {
        const where: EntityFilter<Citizen> = {}
        if (q.query) {
          where.$or = [
            { fullName: { $contains: q.query } },
            { address: { $contains: q.query } },
            { phones: { $contains: q.query } },
            { emails: { $contains: q.query } },
          ]
        }
        if (q.gender) where.gender = q.gender
        if (q.region) where.region = { $contains: q.region }
        if (q.locality) where.locality = { $contains: q.locality }
        const [found, total] = await Promise.all([
          citizens.find({ where, limit: rows(q.limit) }),
          citizens.count(where),
        ])
        return { total, citizens: found.map(citizenView) }
      },
    }),

    get_citizen: tool({
      description: 'Показати громадянина за ID у Супліці разом з його зверненнями.',
      inputSchema: jsonSchema<{ id: string }>({
        type: 'object',
        properties: { id: { type: 'string', description: 'ID громадянина в Супліці' } },
        required: ['id'],
        additionalProperties: false,
      }),
      execute: async ({ id }) => {
        const c = await citizens.findId(id)
        if (!c) return { error: 'Громадянина не знайдено' }
        const own = await appeals.find({ where: { citizenId: id }, limit: maxRows })
        return { citizen: citizenView(c), appeals: own.map(appealView) }
      },
    }),

    find_citizens_in_docnet: tool({
      description:
        'Знайти громадян у реєстрі DocNet за частиною ПІБ (наприклад, прізвищем, як у тексті звернення). Знайдені зберігаються в Супліці, тож їх ID можна передавати іншим інструментам. Для кожного — дата народження, адреса й скільки його звернень у DocNet: за ними відрізняй однофамільців. Запропонуй користувачеві кілька найімовірніших збігів і поясни чому.',
      inputSchema: jsonSchema<{ name: string; limit?: number }>({
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Частина ПІБ, щонайменше 2 літери' },
          limit: { type: 'integer', minimum: 1, maximum: 20, description: 'Скільки показати, до 20; типово 10' },
        },
        required: ['name'],
        additionalProperties: false,
      }),
      execute: async ({ name, limit }) => {
        try {
          return await lookups.findCitizens(name, Math.min(Math.max(limit ?? 10, 1), 20))
        } catch (err) {
          return { error: (err as Error).message }
        }
      },
    }),

    find_providers: tool({
      description:
        'Знайти постачальника (оператора), якому писати запит щодо звернення: серед тих, кому відділ уже надсилав запити (requestCount — скільки), за частиною назви або кодом ЄДРПОУ, як у тексті звернення. Якщо там немає, шукає в довіднику організацій DocNet. Повертає providerId для open_provider_request. Запропонуй користувачеві найімовірнішого й поясни чому; схожі назви перевіряй за ЄДРПОУ.',
      inputSchema: jsonSchema<{ text: string }>({
        type: 'object',
        properties: {
          text: { type: 'string', description: 'Частина назви (наприклад, «Київстар») або код ЄДРПОУ' },
        },
        required: ['text'],
        additionalProperties: false,
      }),
      execute: async ({ text }) => {
        const q = text.trim()
        const known = await new Remult(db).repo(Provider).find({
          where: /^\d{6,10}$/.test(q)
            ? { edrpou: q }
            : { $or: [{ name: { $contains: q } }, { fullName: { $contains: q } }] },
          limit: 10,
        })
        const found = known.length
          ? known.map((p) => ({ id: p.id, name: p.name, edrpou: p.edrpou, requestCount: p.requestCount }))
          : await ProvidersController.search(q).catch((err: Error) => ({ error: err.message }))
        if (!Array.isArray(found)) return found
        return {
          providers: found.map((p) => ({
            providerId: p.id,
            name: p.name,
            edrpou: p.edrpou,
            requestCount: p.requestCount,
          })),
          source: known.length ? 'ті, кому відділ надсилав запити' : 'довідник організацій DocNet',
        }
      },
    }),

    open_provider_request: tool({
      description:
        'Відкрити на сторінці проєкт запиту до постачальника щодо звернення: стандартний текст відділу, заповнений даними звернення, з цим постачальником як адресатом. Користувач читає й править його там, бачить PDF і може його завантажити. Нічого не записує.',
      inputSchema: jsonSchema<{ id: string; providerId: string }>({
        type: 'object',
        properties: {
          id: { type: 'string', description: 'ID звернення в Супліці' },
          providerId: { type: 'string', description: 'ID постачальника з find_providers' },
        },
        required: ['id', 'providerId'],
        additionalProperties: false,
      }),
      execute: async ({ id, providerId }) => {
        const provider = await new Remult(db).repo(Provider).findId(providerId)
        if (!provider) return { error: 'Постачальника не знайдено: знайдіть його через find_providers' }
        return { opened: true, path: `/appeals/${id}/request?provider=${providerId}`, addressee: provider.name }
      },
    }),

    get_citizen_appeals_in_docnet: tool({
      description:
        'Показати звернення громадянина в DocNet, від найновішого: номер, дату, стан, основне питання, короткий зміст і хто виконував (executorId — виконавець у Супліці, якщо він є). Якщо є попередні звернення, одразу скажи про це користувачеві й запропонуй доручити нове звернення тому, хто виконував останнє, зважаючи на його навантаження (openAppealCount у get_executor).',
      inputSchema: jsonSchema<{ citizenId: string }>({
        type: 'object',
        properties: { citizenId: { type: 'string', description: 'ID громадянина в Супліці' } },
        required: ['citizenId'],
        additionalProperties: false,
      }),
      execute: async ({ citizenId }) => {
        try {
          return { citizenId, appeals: await lookups.citizenAppeals(citizenId, 20) }
        } catch (err) {
          return { error: (err as Error).message }
        }
      },
    }),

    get_citizen_options: tool({
      description:
        "Показати списки DocNet «Категорія» (пільгові та сімейні категорії, як-от «Багатодітна сім'я», «Одинока мати») і «Соціальний стан» (як-от «Пенсіонер», «Безробітний») з кодами, щоб запропонувати їх за текстом звернення.",
      inputSchema: jsonSchema<Record<string, never>>({ type: 'object', properties: {}, additionalProperties: false }),
      execute: () => lookups.citizenOptions(),
    }),

    get_question_classifier: tool({
      description:
        'Показати класифікатор питань звернень із DocNet: групи питань («Група питань») і питання («Питання»), ' +
        'як їх вибирають під час реєстрації звернення. Без groupCode: усі групи з їхніми питаннями. З groupCode: ' +
        'питання цієї групи разом із підпитаннями; підпитання, з якого має починатися «Короткий зміст», ' +
        'записане як «МЗ_0301_3_01_Назва». Питання з кодом, що починається з «-», належать до старої редакції; ' +
        'не пропонуй їх. Щоб запропонувати класифікацію звернення, прочитай його текст і назви групу, питання й ' +
        'підпитання з кодами та коротко поясни чому.',
      inputSchema: jsonSchema<{ groupCode?: string }>({
        type: 'object',
        properties: { groupCode: { type: 'string', description: 'Код групи питань, наприклад «030»' } },
        additionalProperties: false,
      }),
      execute: async ({ groupCode }) => {
        const groups = await questionGroups.find(groupCode ? { where: { code: groupCode } } : {})
        if (groups.length === 0) {
          return groupCode
            ? { error: `Групи питань з кодом ${groupCode} немає.` }
            : {
                error:
                  'Класифікатора в Супліці ще немає: його треба оновити з DocNet на сторінці «Групи питань та питання».',
              }
        }
        const found = await questions.find({ where: { groupId: { $in: groups.map((g) => g.id) } } })
        return {
          groups: groups.map((g) => ({
            code: g.code,
            name: g.name,
            questions: found
              .filter((q) => q.groupId === g.id)
              .map((q) => ({
                code: q.code,
                name: q.name,
                ...(groupCode ? { subtopics: q.subtopics ? q.subtopics.split('\n') : [] } : {}),
              })),
          })),
        }
      },
    }),

    search_executors: tool({
      description: 'Знайти виконавців (працівників) у Супліці за частиною ПІБ або посади.',
      inputSchema: jsonSchema<{ query?: string; limit?: number }>({
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Частина ПІБ або посади' },
          limit: limitSchema,
        },
        additionalProperties: false,
      }),
      execute: async (q) => {
        const where: EntityFilter<Executor> = q.query
          ? { $or: [{ fullName: { $contains: q.query } }, { positions: { $contains: q.query } }] }
          : {}
        const [found, total] = await Promise.all([
          executors.find({ where, limit: rows(q.limit) }),
          executors.count(where),
        ])
        return { total, executors: found.map(executorView) }
      },
    }),

    get_executor: tool({
      description: 'Показати виконавця за ID у Супліці разом зі зверненнями, які він виконує.',
      inputSchema: jsonSchema<{ id: string }>({
        type: 'object',
        properties: { id: { type: 'string', description: 'ID виконавця в Супліці' } },
        required: ['id'],
        additionalProperties: false,
      }),
      execute: async ({ id }) => {
        const e = await executors.findId(id)
        if (!e) return { error: 'Виконавця не знайдено' }
        const own = await appeals.find({ where: { executorId: id }, limit: maxRows })
        return { executor: executorView(e), appeals: own.map(appealView) }
      },
    }),

    ...(texts && {
      read_appeal_document: tool({
        description:
          'Прочитати збережений текст основного документа звернення (скану) за ID звернення в Супліці. Нічого не розпізнає: якщо тексту ще немає, повертає recognized: false.',
        inputSchema: jsonSchema<{ id: string }>({
          type: 'object',
          properties: { id: { type: 'string', description: 'ID звернення в Супліці' } },
          required: ['id'],
          additionalProperties: false,
        }),
        execute: async ({ id }) => {
          try {
            const t = await texts.text(id)
            return t === null ? { recognized: false } : documentText(t)
          } catch (err) {
            if (err instanceof AppealTextError) return { error: err.message }
            throw err
          }
        },
      }),

      recognize_appeal_document: tool({
        description:
          'Розпізнати основний документ звернення моделлю OCR і зберегти текст у Супліці замість попереднього. Викликай, лише коли користувач просить розпізнати документ або коли тексту ще немає, а він потрібен для відповіді. instructions — необов’язкові вказівки від користувача: на якій частині зосередитися або в якій формі видати текст (наприклад, «лише показники лічильника таблицею»). Триває до хвилини. Текст, виправлений людиною, не замінює.',
        inputSchema: jsonSchema<{ id: string; instructions?: string }>({
          type: 'object',
          properties: {
            id: { type: 'string', description: 'ID звернення в Супліці' },
            instructions: { type: 'string', description: 'Вказівки для розпізнавання, словами користувача' },
          },
          required: ['id'],
          additionalProperties: false,
        }),
        execute: async ({ id, instructions }) => {
          try {
            return { appealId: id, ...documentText(await texts.recognize(id, instructions, false)) }
          } catch (err) {
            if (err instanceof AppealTextError) return { error: err.message }
            throw err
          }
        },
      }),
    }),

    ...(actions && {
      create_resolution_in_docnet: tool({
        description:
          'Створити в DocNet проєкт резолюції до звернення: кому доручити, з якою роллю, з яким текстом і терміном. Записує в DocNet, тому виконується лише після того, як користувач підтвердить його в чаті; підписує керівник у DocNet. Спершу запропонуй проєкт словами й узгодь його з користувачем, потім викликай. Без тексту — «Прошу опрацювати встановленим порядком», без терміну — 14 календарних днів від сьогодні. Відповідальний — рівно один. ID виконавців бери з search_executors. Можливо, лише поки звернення на розгляді.',
        inputSchema: jsonSchema<{
          id: string
          text?: string
          executionTerm?: string
          executors: { executorId: string; role: ExecRole; responsible?: boolean }[]
        }>({
          type: 'object',
          properties: {
            id: { type: 'string', description: 'ID звернення в Супліці' },
            text: { type: 'string', description: 'Текст резолюції' },
            executionTerm: { type: 'string', description: 'Термін виконання, РРРР-ММ-ДД' },
            executors: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                properties: {
                  executorId: { type: 'string', description: 'ID виконавця в Супліці' },
                  role: {
                    type: 'string',
                    enum: [...execRoles],
                    description: 'MAIN головний, COEXECUTOR співвиконавець, CONTROLLER контролер, INFO до відома',
                  },
                  responsible: { type: 'boolean', description: 'Відповідальний за виконання' },
                },
                required: ['executorId', 'role'],
                additionalProperties: false,
              },
            },
          },
          required: ['id', 'executors'],
          additionalProperties: false,
        }),
        needsApproval: plan('resolution', () => ({ kind: 'resolution' })),
        execute: async ({ id, text, executionTerm, executors }, { toolCallId }) => {
          // With nobody marked, the first main executor answers for it, as in DocNet.
          const marked =
            executors.find((x) => x.responsible) ?? executors.find((x) => x.role === 'MAIN') ?? executors[0]
          try {
            const made = await actions.createDraftResolution(toolCallId, id, {
              text: text?.trim() || defaultResolutionText,
              executionTerm: executionTerm?.trim() || defaultTerm(),
              executors: executors.map((x) => ({ ...x, responsible: x === marked })),
            })
            return {
              appealId: id,
              createdInDocNet: true,
              state: 'Проєкт, не підписано',
              responsibleSet: made.responsibleSet,
            }
          } catch (err) {
            if (err instanceof DocnetWriteError) return { appealId: id, error: err.message }
            throw err
          }
        },
      }),

      set_appeal_citizen_in_docnet: tool({
        description:
          'Вказати в DocNet громадянина, від якого звернення, так само, як це робить картка звернення в DocNet: ПІБ, стать, категорія, соціальний стан, місце роботи, адреса й контакти копіюються з реєстру та з його останнього звернення, а позначка повторності й попереднє звернення ставляться за правилами DocNet. Записує в DocNet, тому виконується лише після того, як користувач підтвердить його в чаті. Спершу знайди громадянина (find_citizens_in_docnet), узгодь із користувачем, кого саме, і лише тоді викликай. categoryCode і socialStatusCode (з get_citizen_options) передавай, лише якщо текст звернення прямо вказує інше, ніж у реєстрі, і поясни це.',
        inputSchema: jsonSchema<{ id: string; citizenId: string; categoryCode?: string; socialStatusCode?: string }>({
          type: 'object',
          properties: {
            id: { type: 'string', description: 'ID звернення в Супліці' },
            citizenId: { type: 'string', description: 'ID громадянина в Супліці' },
            categoryCode: { type: 'string', description: 'Код категорії, наприклад «7.13»' },
            socialStatusCode: { type: 'string', description: 'Код соціального стану, наприклад «8.1»' },
          },
          required: ['id', 'citizenId'],
          additionalProperties: false,
        }),
        needsApproval: plan('citizen', () => ({ kind: 'citizen' })),
        execute: async ({ id, citizenId, categoryCode, socialStatusCode }, { toolCallId }) => {
          try {
            const repeat = await actions.setCitizen(toolCallId, id, {
              citizenId,
              categoryCode: categoryCode?.trim() || undefined,
              socialStatusCode: socialStatusCode?.trim() || undefined,
            })
            const after = await appeals.findId(id)
            return {
              appealId: id,
              changedInDocNet: true,
              citizen: after?.citizenName,
              category: after?.citizenCategory,
              socialStatus: after?.citizenSocialStatus,
              repeatMark: after?.repeatMark ?? repeat.repeatMark,
              previousAppeal: repeat.previousAppeal,
            }
          } catch (err) {
            if (err instanceof DocnetWriteError) return { appealId: id, error: err.message }
            throw err
          }
        },
      }),

      register_appeal_in_docnet: tool({
        description:
          'Зареєструвати нове (ще не зареєстроване) звернення в DocNet, так само, як це робить картка DocNet: DocNet дасть йому наступний номер у журналі й передасть на розгляд. Записує в DocNet, тому виконується лише після того, як користувач підтвердить його в чаті. Перед реєстрацією переконайся, що вказано громадянина, групу питань, основне питання й короткий зміст, і запропонуй виправити, чого бракує.',
        inputSchema: jsonSchema<{ id: string }>({
          type: 'object',
          properties: { id: { type: 'string', description: 'ID звернення в Супліці' } },
          required: ['id'],
          additionalProperties: false,
        }),
        needsApproval: plan('registration', () => ({ kind: 'registration' })),
        execute: async ({ id }, { toolCallId }) => {
          try {
            const done = await actions.register(toolCallId, id)
            return { appealId: id, registeredInDocNet: true, regNumber: done.regNumber, state: done.state }
          } catch (err) {
            if (err instanceof DocnetWriteError) return { appealId: id, error: err.message }
            throw err
          }
        },
      }),

      create_provider_request_in_docnet: tool({
        description:
          'Створити в DocNet запит до постачальника щодо звернення: непідписаний вихідний документ «Запит до операторів ЗВГ» зі стандартним текстом відділу, заповненим даними звернення, у PDF, адресований постачальнику; виконавець потім надсилає його на підпис у DocNet. Записує в DocNet, тому виконується лише після того, як користувач підтвердить його в чаті. Спершу знайди постачальника (find_providers) і узгодь його з користувачем; підписує виконавець звернення, якщо користувач не назвав іншого підписанта. Якщо лист треба змінити, відкрий його на сторінці (open_provider_request) замість цього.',
        inputSchema: jsonSchema<{ id: string; providerId: string; signerName?: string }>({
          type: 'object',
          properties: {
            id: { type: 'string', description: 'ID звернення в Супліці' },
            providerId: { type: 'string', description: 'ID постачальника з find_providers' },
            signerName: {
              type: 'string',
              description: 'Хто підписує, як у листі: «Ім’я ПРІЗВИЩЕ», лише якщо не виконавець звернення',
            },
          },
          required: ['id', 'providerId'],
          additionalProperties: false,
        }),
        needsApproval: plan('request', () => ({ kind: 'request' })),
        execute: async ({ id, providerId, signerName }, { toolCallId }) => {
          try {
            const letter = await ProvidersController.draft(id, providerId)
            // The executor signs, as in the standard letter, unless the user named someone else.
            const signed = { ...letter, signerName: signerName?.trim() || letter.signerName }
            if (!signed.signerName) return { appealId: id, error: 'Звернення не має виконавця: назви підписанта' }
            const made = await actions.createRequest(toolCallId, id, providerId, signed)
            return {
              appealId: id,
              createdInDocNet: true,
              draftNumber: made.draftNumber,
              sentBy: made.sentBy === 'govUA' ? 'СЕВ ОВВ' : 'пошта',
              next: 'Виконавець надсилає запит на підпис у DocNet',
            }
          } catch (err) {
            if (err instanceof DocnetWriteError) return { appealId: id, error: err.message }
            throw err
          }
        },
      }),

      set_appeal_classification_in_docnet: tool({
        description:
          'Змінити в DocNet класифікацію звернення: групу питань, питання і, за потреби, «Короткий зміст». Записує в DocNet, тому виконується лише після того, як користувач підтвердить його в чаті. Спершу прочитай звернення (get_appeal, текст документа) і класифікатор (get_question_classifier), порівняй із поточною класифікацією, поясни словами, що й чому змінити, і лише тоді викликай. Коди бери з get_question_classifier; питання має належати до групи. «Короткий зміст» передавай, лише якщо його треба змінити: він починається з підпитання, як-от «МЗ_0301_3_01_Незгода зі зняттям коштів з ОР», і далі може мати суть звернення.',
        inputSchema: jsonSchema<{ id: string; groupCode: string; questionCode: string; summary?: string }>({
          type: 'object',
          properties: {
            id: { type: 'string', description: 'ID звернення в Супліці' },
            groupCode: { type: 'string', description: 'Код групи питань, наприклад «030»' },
            questionCode: { type: 'string', description: 'Код питання, наприклад «0301»' },
            summary: { type: 'string', description: 'Новий «Короткий зміст»; без нього лишається поточний' },
          },
          required: ['id', 'groupCode', 'questionCode'],
          additionalProperties: false,
        }),
        needsApproval: plan('classification', (input: { id: string; summary?: string }) => ({
          kind: 'classification',
          summary: input.summary?.trim() || undefined,
        })),
        execute: async ({ id, groupCode, questionCode, summary }, { toolCallId }) => {
          try {
            await actions.setClassification(toolCallId, id, {
              groupCode: groupCode.trim(),
              questionCode: questionCode.trim(),
              summary: summary?.trim() || undefined,
            })
            const after = await appeals.findId(id)
            return {
              appealId: id,
              changedInDocNet: true,
              questionGroup: after?.questionGroupName,
              mainQuestion: after?.questionName,
              summary: after?.summary,
            }
          } catch (err) {
            if (err instanceof DocnetWriteError) return { appealId: id, error: err.message }
            throw err
          }
        },
      }),
    }),

    appeal_totals: tool({
      description:
        'Підсумки по зверненнях у Супліці: скільки всього, і скільки за кожним станом, типом і виконавцем (до 20 виконавців з найбільшою кількістю).',
      inputSchema: jsonSchema<Record<string, never>>({ type: 'object', properties: {}, additionalProperties: false }),
      execute: async () => {
        const [total, byState, byType, byExecutor] = await Promise.all([
          appeals.count(),
          appeals.groupBy({ group: ['state'], orderBy: { $count: 'desc' } }),
          appeals.groupBy({ group: ['appealType'], orderBy: { $count: 'desc' } }),
          appeals.groupBy({ group: ['executor'], orderBy: { $count: 'desc' }, limit: 20 }),
        ])
        return {
          total,
          byState: byState.map((g) => ({ state: g.state, count: g.$count })),
          byType: byType.map((g) => ({ type: g.appealType, count: g.$count })),
          byExecutor: byExecutor.map((g) => ({ executor: g.executor, count: g.$count })),
        }
      },
    }),
  }
}

/** A document's text for the model, cut to a size it reads well. */
function documentText(t: AppealText) {
  const limit = 30_000
  return {
    text: t.text.length > limit ? `${t.text.slice(0, limit)}\n[… текст обрізано]` : t.text,
    model: t.model,
    instructions: t.instructions,
    correctedByPerson: t.correctedAt !== null,
  }
}
