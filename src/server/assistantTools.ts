import { jsonSchema, tool, type ToolSet } from 'ai'
import { Remult, type DataProvider, type EntityFilter } from 'remult'
import { Appeal } from '../shared/Appeal.js'
import { Citizen } from '../shared/Citizen.js'
import { Executor } from '../shared/Executor.js'
import { ResolutionDraft, resolutionRoles, type DraftExecutor } from '../shared/ResolutionDraft.js'
import { AppealTextError, type AppealText, type AppealTexts } from './appealTexts.js'
import { DraftError, type Store } from './store.js'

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
    assignedInSuplika: a.assignedExecutorId
      ? { executorId: a.assignedExecutorId, executor: a.assignedExecutorName, notYetInDocNet: true }
      : null,
    executionTerm: a.executionTerm,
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

function draftView(d: ResolutionDraft) {
  return {
    text: d.text,
    executionTerm: d.executionTerm,
    executors: d.executors,
    updatedAt: d.updatedAt.toISOString(),
    sentToDocNet: false,
  }
}

function executorView(e: Executor) {
  return {
    id: e.id,
    fullName: e.fullName,
    positions: e.positions,
    appealCount: e.appealCount,
    // The workload: appeals not yet closed whose current executor they are.
    openAppealCount: e.openAppealCount,
  }
}

/**
 * The assistant's tools: read-only queries over Suplika's database, run on the server, and, with texts, reading an
 * appeal's document. They change nothing; imports, assignments and deletions stay in the interface.
 */
export function assistantTools(
  db: DataProvider,
  texts: AppealTexts | undefined,
  drafts: Pick<Store, 'saveResolutionDraft' | 'deleteResolutionDraft'>,
): ToolSet {
  const remult = new Remult(db)
  const appeals = remult.repo(Appeal)
  const citizens = remult.repo(Citizen)
  const executors = remult.repo(Executor)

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
        const written = await remult
          .repo(ResolutionDraft)
          .find({ where: { appealId: { $in: found.map((a) => a.id) } } })
        return {
          appeals: found.map((a) => {
            const d = written.find((x) => x.appealId === a.id)
            return { ...appealView(a), resolutionDraft: d ? draftView(d) : null }
          }),
        }
      },
    }),

    save_resolution_draft: tool({
      description:
        'Записати проєкт резолюції до звернення в Супліці, замість наявного проєкту. Лише в Супліці: у DocNet нічого не надсилається. Викликай, коли користувач просить розписати звернення, призначити виконавця чи змінити проєкт резолюції. Передавай увесь проєкт: текст, термін і всіх виконавців. Без тексту — «Прошу опрацювати встановленим порядком», без терміну — 14 календарних днів від сьогодні. Відповідальний — один; якщо не позначено, ним стає перший головний виконавець. ID виконавців бери з search_executors.',
      inputSchema: jsonSchema<{ id: string; text?: string; executionTerm?: string; executors: DraftExecutor[] }>({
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
                  enum: [...resolutionRoles],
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
      execute: async ({ id, text, executionTerm, executors }) => {
        try {
          const d = await drafts.saveResolutionDraft(id, {
            text,
            executionTerm,
            executors: executors.map((x) => ({ ...x, responsible: !!x.responsible })),
          })
          return { appealId: id, resolutionDraft: draftView(d), sentToDocNet: false }
        } catch (err) {
          if (err instanceof DraftError) return { error: err.message }
          throw err
        }
      },
    }),

    delete_resolution_draft: tool({
      description:
        'Видалити проєкт резолюції звернення в Супліці разом із призначенням виконавця, яке він зробив. Лише на прохання користувача.',
      inputSchema: jsonSchema<{ id: string }>({
        type: 'object',
        properties: { id: { type: 'string', description: 'ID звернення в Супліці' } },
        required: ['id'],
        additionalProperties: false,
      }),
      execute: async ({ id }) => ({ appealId: id, deleted: await drafts.deleteResolutionDraft(id) }),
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
