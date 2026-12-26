import { Provider } from '../shared/Provider.js'
import { Question, QuestionGroup } from '../shared/Question.js'
import { Remult, SqlDatabase, type ClassType, type DataProvider } from 'remult'
import { Appeal } from '../shared/Appeal.js'
import { Citizen } from '../shared/Citizen.js'
import { Executor } from '../shared/Executor.js'
import { Request } from '../shared/Request.js'
import { RequestDraft } from '../shared/RequestDraft.js'
import { Resolution, ResolutionExecutor } from '../shared/Resolution.js'
import { v7 as uuidv7 } from 'uuid'
import type { UIMessage } from 'ai'
import { AssistantChat } from './AssistantChat.js'
import { OcrText } from './OcrText.js'
import { SyncMark } from './SyncMark.js'
import { WritePlan } from './WritePlan.js'
import { CorrectedText } from './CorrectedText.js'
import { StoredFile } from './StoredFile.js'

/** The tables that hold one row per DocNet record, by its ID. */
const docnetTables = ['appeals', 'citizens', 'executors', 'question_groups', 'questions', 'providers', 'requests']

/** The entities whose tables the store needs. */
export const entities = [
  QuestionGroup,
  Question,
  Provider,
  Appeal,
  Citizen,
  Executor,
  Resolution,
  ResolutionExecutor,
  Request,
  RequestDraft,
  StoredFile,
  AssistantChat,
  OcrText,
  WritePlan,
  SyncMark,
  CorrectedText,
]

/** An appeal as the import saves it: DocNet's ID and fields, without Suplika's ID or import time. */
export interface AppealRecord {
  docnetId: number
  regNumber: string | null
  regDate: Date | null
  state: string
  modifiedAt: Date
  file: FileInfo | null
  appealType: string | null
  executor: string | null
  /** YYYY-MM-DD. */
  executionTerm: string | null
  /** The DocNet ID of the citizen DocNet links the appeal to. */
  docnetCitizenId: number | null
  /** The DocNet ID of the person executing the appeal. */
  docnetExecutorId: number | null
  /** Who the appeal is on consideration with, as DocNet captions them, and their DocNet ID when a person is known. */
  consideredBy: string | null
  docnetConsideredById: number | null
  /** The DocNet IDs of the appeal's group of questions and main question. */
  docnetQuestionGroupId: number | null
  docnetQuestionId: number | null
  /** The DocNet IDs of all the appeal's questions, separated by commas; null when it has none. */
  docnetQuestionIds: string | null
  /** «Короткий зміст». */
  summary: string | null
  citizenCategory: string | null
  citizenSocialStatus: string | null
  repeatMark: string | null
  /** Every resolution on the appeal, in DocNet's order; undefined to keep the stored ones. */
  resolutions?: ResolutionRecord[]
  /** Every request to a provider about the appeal, oldest first; undefined to keep the stored ones. */
  requests?: RequestRecord[]
}

/** A request to a provider as imports save it. */
export interface RequestRecord {
  docnetId: number
  state: string
  draftNumber: string | null
  regNumber: string | null
  regDate: Date | null
  createdAt: Date
  addressee: string | null
  note: string | null
  deliveryWay: string | null
  hasLetter: boolean
}

/** A resolution as imports save it, with DocNet's IDs to rebuild the tree. */
export interface ResolutionRecord {
  docnetId: number
  /** The DocNet ID of the executor entry it delegates from; null for a top-level one. */
  docnetParentExecutorId: number | null
  state: string
  text: string | null
  /** YYYY-MM-DD. */
  executionTerm: string | null
  signer: string | null
  signedAt: Date | null
  madeAt: Date | null
  executors: {
    docnetId: number
    role: string
    responsible: boolean
    /** The person in DocNet; their executor must be saved first. */
    docnetPersonId: number | null
    /** DocNet's caption, kept only when no person is named. */
    name: string | null
    state: string | null
    executedAt: Date | null
  }[]
}

/** A stored executor: Suplika's ID and the fields imports compare. */
export interface StoredExecutor extends ExecutorRecord {
  id: string
}

/** An executor as imports save it: DocNet's IDs and fields. */
export interface ExecutorRecord {
  docnetId: number
  docnetUserId: number | null
  fullName: string
  shortName: string
  /** Separated by «; ». */
  positions: string
}

/** A stored citizen: Suplika's ID and the fields imports compare. */
export interface StoredCitizen extends CitizenRecord {
  id: string
}

/** A citizen as imports save it: DocNet's ID and fields. */
export interface CitizenRecord {
  docnetId: number
  lastName: string
  firstName: string
  middleName: string
  fullName: string
  /** YYYY-MM-DD. */
  birthDate: string | null
  /** DocNet's code: F, M, or ? when not specified. */
  gender: string
  /** The address and contacts, as the Citizen entity documents them; null when DocNet has none. */
  postalCode: string | null
  region: string | null
  locality: string | null
  district: string | null
  street: string | null
  building: string | null
  housing: string | null
  room: string | null
  address: string | null
  phones: string | null
  emails: string | null
}

/** A main document's metadata as stored. */
export interface FileInfo {
  contentType: string
  size: number
  md5: string
  revision: number
}

/** An appeal as stored, with Suplika's ID, to compare with what DocNet has now. */
export interface StoredAppeal extends AppealRecord {
  id: string
}

/** Suplika's store of appeals imported from DocNet and of their files' contents, over the given data provider. */
export class Store {
  readonly #db: DataProvider

  constructor(db: DataProvider) {
    this.#db = db
  }

  /**
   * Creates the tables and columns the entities need and the database does not have yet, and the unique indexes on
   * DocNet IDs. Drops nothing.
   */
  async ensureSchema(): Promise<void> {
    const remult = new Remult(this.#db)
    // Every entity in entities, so a new one gets its table without being listed twice.
    await this.#db.ensureSchema?.(entities.map((e: ClassType<unknown>) => remult.repo(e).metadata))
    // Remult's upsert finds, then inserts: two imports at once both insert. The index refuses the second copy (the
    // classifier was stored twice so, 2026-12-26).
    if (this.#db instanceof SqlDatabase) {
      for (const table of docnetTables) {
        await this.#db
          .createCommand()
          .execute(`create unique index if not exists ${table}_docnet_id_key on ${table} (docnet_id)`)
      }
    }
  }

  /**
   * Saves appeals in one transaction, matching stored ones by DocNet ID: an appeal already stored keeps its ID and
   * gets the new fields. Each is assigned the stored citizen DocNet links it to, unless a different citizen was
   * assigned in Suplika; save the citizens first.
   */
  async saveAppeals(appeals: AppealRecord[]): Promise<void> {
    if (appeals.length === 0) {
      return
    }

    const importedAt = new Date()
    await this.#db.transaction(async (tx) => {
      const remult = new Remult(tx)
      const reassigned = new Set(
        (
          await remult.repo(Appeal).find({
            where: { docnetId: { $in: appeals.map((a) => a.docnetId) }, citizenAssignedAt: { $ne: null } },
          })
        ).map((a) => a.docnetId),
      )
      const citizenIds = [...new Set(appeals.flatMap((a) => (a.docnetCitizenId === null ? [] : [a.docnetCitizenId])))]
      const citizens = new Map(
        citizenIds.length === 0
          ? []
          : (await remult.repo(Citizen).find({ where: { docnetId: { $in: citizenIds } } })).map((c) => [
              c.docnetId,
              c.id,
            ]),
      )

      const executorIds = [
        ...new Set(appeals.flatMap((a) => [a.docnetExecutorId, a.docnetConsideredById].filter((id) => id !== null))),
      ]
      const executors = new Map(
        executorIds.length === 0
          ? []
          : (await remult.repo(Executor).find({ where: { docnetId: { $in: executorIds } } })).map((e) => [
              e.docnetId,
              e.id,
            ]),
      )

      await remult.repo(Appeal).upsert(
        appeals.map((a) => ({
          where: { docnetId: a.docnetId },
          set: {
            docnetExecutorId: a.docnetExecutorId,
            executorId: a.docnetExecutorId === null ? null : (executors.get(a.docnetExecutorId) ?? null),
            consideredBy: a.consideredBy,
            docnetConsideredById: a.docnetConsideredById,
            consideredById: a.docnetConsideredById === null ? null : (executors.get(a.docnetConsideredById) ?? null),
            docnetCitizenId: a.docnetCitizenId,
            ...(reassigned.has(a.docnetId)
              ? {}
              : { citizenId: a.docnetCitizenId === null ? null : (citizens.get(a.docnetCitizenId) ?? null) }),
            regNumber: a.regNumber,
            regDate: a.regDate,
            state: a.state,
            modifiedAt: a.modifiedAt,
            importedAt,
            fileContentType: a.file?.contentType ?? null,
            fileSize: a.file?.size ?? null,
            fileMd5: a.file?.md5 ?? null,
            fileRevision: a.file?.revision ?? null,
            appealType: a.appealType,
            executor: a.executor,
            executionTerm: a.executionTerm,
            docnetQuestionGroupId: a.docnetQuestionGroupId,
            docnetQuestionId: a.docnetQuestionId,
            docnetQuestionIds: a.docnetQuestionIds,
            summary: a.summary,
            citizenCategory: a.citizenCategory,
            citizenSocialStatus: a.citizenSocialStatus,
            repeatMark: a.repeatMark,
          },
        })),
      )
      await replaceResolutions(remult, appeals)
      await replaceRequests(remult, appeals)
    })
  }

  /** The DocNet ID of the stored request with this Suplika ID. */
  async requestDocnetId(id: string): Promise<number | undefined> {
    return (await new Remult(this.#db).repo(Request).findId(id))?.docnetId
  }

  /** The DocNet ID of the stored provider with this Suplika ID. */
  async providerDocnetId(id: string): Promise<number | undefined> {
    return (await new Remult(this.#db).repo(Provider).findId(id))?.docnetId
  }

  /** Of the stored appeals with these Suplika IDs, those last read from DocNet before the given time. */
  async appealsImportedBefore(ids: string[], before: Date): Promise<string[]> {
    if (ids.length === 0) return []
    const found = await new Remult(this.#db)
      .repo(Appeal)
      .find({ where: { id: { $in: ids }, importedAt: { $lt: before } } })
    return found.map((a) => a.id)
  }

  /**
   * How far the fetches of new appeals have reached, by DocNet's clock: the saved mark or, before the first, the latest
   * modification time among the stored appeals; undefined when there is neither.
   */
  async newAppealsReached(): Promise<Date | undefined> {
    const r = new Remult(this.#db)
    const mark = await r.repo(SyncMark).findId('new-appeals')
    if (mark) return mark.reached
    return (await r.repo(Appeal).findFirst({}, { orderBy: { modifiedAt: 'desc' } }))?.modifiedAt
  }

  /** Records how far the fetches of new appeals have reached; never moves the mark back. */
  async setNewAppealsReached(reached: Date): Promise<void> {
    const marks = new Remult(this.#db).repo(SyncMark)
    const mark = await marks.findId('new-appeals')
    if (!mark) await marks.insert({ id: 'new-appeals', reached })
    else if (reached > mark.reached) await marks.update('new-appeals', { reached })
  }

  /** Of the stored citizens or executors with these Suplika IDs, the DocNet IDs of those read before the given time. */
  async staleDocnetIds(kind: 'citizens' | 'executors', ids: string[], before?: Date): Promise<number[]> {
    if (ids.length === 0) return []
    const where = { id: { $in: ids }, ...(before ? { importedAt: { $lt: before } } : {}) }
    const found =
      kind === 'citizens'
        ? await new Remult(this.#db).repo(Citizen).find({ where })
        : await new Remult(this.#db).repo(Executor).find({ where })
    return found.map((x) => x.docnetId)
  }

  /** Returns the DocNet IDs of the stored appeals with these Suplika IDs. */
  async appealDocnetIds(ids: string[]): Promise<number[]> {
    if (ids.length === 0) {
      return []
    }

    return (await new Remult(this.#db).repo(Appeal).find({ where: { id: { $in: ids } } })).map((a) => a.docnetId)
  }

  /** Returns the stored appeals with the given DocNet IDs, in no particular order. */
  async appealsByDocnetIds(ids: number[]): Promise<StoredAppeal[]> {
    if (ids.length === 0) {
      return []
    }

    const appeals = await new Remult(this.#db).repo(Appeal).find({ where: { docnetId: { $in: ids } } })

    return appeals.map((a) => ({
      id: a.id,
      docnetId: a.docnetId,
      regNumber: a.regNumber,
      regDate: a.regDate,
      state: a.state,
      modifiedAt: a.modifiedAt,
      appealType: a.appealType,
      executor: a.executor,
      executionTerm: a.executionTerm,
      docnetCitizenId: a.docnetCitizenId,
      docnetExecutorId: a.docnetExecutorId,
      consideredBy: a.consideredBy,
      docnetConsideredById: a.docnetConsideredById,
      docnetQuestionGroupId: a.docnetQuestionGroupId,
      docnetQuestionId: a.docnetQuestionId,
      docnetQuestionIds: a.docnetQuestionIds,
      summary: a.summary,
      citizenCategory: a.citizenCategory,
      citizenSocialStatus: a.citizenSocialStatus,
      repeatMark: a.repeatMark,
      file:
        a.fileMd5 === null
          ? null
          : {
              contentType: a.fileContentType ?? '',
              size: a.fileSize ?? 0,
              md5: a.fileMd5,
              revision: a.fileRevision ?? 0,
            },
    }))
  }

  /**
   * Deletes the appeals with the given Suplika IDs in one transaction, and the stored files no remaining appeal uses.
   * Returns how many appeals were deleted.
   */
  async deleteAppeals(ids: string[]): Promise<number> {
    if (ids.length === 0) {
      return 0
    }

    let deleted = 0
    await this.#db.transaction(async (tx) => {
      const remult = new Remult(tx)
      const appeals = remult.repo(Appeal)
      const doomed = await appeals.find({ where: { id: { $in: ids } } })
      deleted = await appeals.deleteMany({ where: { id: { $in: doomed.map((a) => a.id) } } })
      await remult.repo(ResolutionExecutor).deleteMany({ where: { appealId: { $in: doomed.map((a) => a.id) } } })
      await remult.repo(Resolution).deleteMany({ where: { appealId: { $in: doomed.map((a) => a.id) } } })
      await remult.repo(Request).deleteMany({ where: { appealId: { $in: doomed.map((a) => a.id) } } })
      await remult.repo(RequestDraft).deleteMany({ where: { appealId: { $in: doomed.map((a) => a.id) } } })

      const md5s = [...new Set(doomed.flatMap((a) => (a.fileMd5 === null ? [] : [a.fileMd5])))]
      const stillUsed = new Set((await appeals.find({ where: { fileMd5: { $in: md5s } } })).map((a) => a.fileMd5))
      const unused = md5s.filter((m) => !stillUsed.has(m))
      if (unused.length > 0) {
        await remult.repo(StoredFile).deleteMany({ where: { md5: { $in: unused } } })
      }
    })

    return deleted
  }

  /** The assistant's most recently changed conversation, or undefined when there is none. */
  async latestAssistantChat(): Promise<{ id: string; messages: UIMessage[] } | undefined> {
    const chat = await new Remult(this.#db).repo(AssistantChat).findFirst({}, { orderBy: { updatedAt: 'desc' } })
    return chat && { id: chat.id, messages: chat.messages }
  }

  /** Saves a conversation with all its messages, replacing what was stored under its ID. */
  async saveAssistantChat(id: string, messages: UIMessage[]): Promise<void> {
    const now = new Date()
    const repo = new Remult(this.#db).repo(AssistantChat)
    const existing = await repo.findId(id)
    if (existing) {
      await repo.update(id, { messages, updatedAt: now })
    } else {
      await repo.insert({ id, messages, createdAt: now, updatedAt: now })
    }
  }

  /**
   * Deletes the citizens with the given Suplika IDs in one transaction, and returns how many it deleted. Their stored
   * appeals lose the citizen, and any citizen assigned in Suplika with it; they keep DocNet's reference, so importing
   * them again links the citizen again once imported.
   */
  async deleteCitizens(ids: string[]): Promise<number> {
    if (ids.length === 0) {
      return 0
    }

    let deleted = 0
    await this.#db.transaction(async (tx) => {
      const remult = new Remult(tx)
      await remult
        .repo(Appeal)
        .updateMany({ where: { citizenId: { $in: ids } }, set: { citizenId: null, citizenAssignedAt: null } })
      deleted = await remult.repo(Citizen).deleteMany({ where: { id: { $in: ids } } })
    })

    return deleted
  }

  /**
   * Deletes the executors with these Suplika IDs and returns how many it deleted. Their appeals keep the executor's
   * name and DocNet ID, so importing the executor again links them back.
   */
  async deleteExecutors(ids: string[]): Promise<number> {
    if (ids.length === 0) {
      return 0
    }

    let deleted = 0
    await this.#db.transaction(async (tx) => {
      const remult = new Remult(tx)
      await remult.repo(Appeal).updateMany({ where: { executorId: { $in: ids } }, set: { executorId: null } })
      await remult.repo(Appeal).updateMany({ where: { consideredById: { $in: ids } }, set: { consideredById: null } })
      // Resolutions keep naming them, as text.
      for (const e of await remult.repo(Executor).find({ where: { id: { $in: ids } } })) {
        await remult
          .repo(ResolutionExecutor)
          .updateMany({ where: { executorId: e.id }, set: { executorId: null, unit: e.fullName } })
      }
      deleted = await remult.repo(Executor).deleteMany({ where: { id: { $in: ids } } })
    })

    return deleted
  }

  /**
   * Saves citizens, matching stored ones by DocNet ID: a citizen already stored keeps its ID and gets the new fields.
   * Saves a thousand at a time, each batch in one transaction.
   */
  async saveCitizens(citizens: CitizenRecord[]): Promise<void> {
    const importedAt = new Date()
    for (let i = 0; i < citizens.length; i += 1000) {
      const batch = citizens.slice(i, i + 1000)
      await this.#db.transaction(async (tx) => {
        await new Remult(tx)
          .repo(Citizen)
          .upsert(batch.map((c) => ({ where: { docnetId: c.docnetId }, set: { ...c, importedAt } })))
      })
    }
  }

  /**
   * Assigns citizens to the stored appeals that have none yet, DocNet links to a stored citizen, and were not
   * reassigned in Suplika. Returns how many appeals it assigned.
   */
  async linkCitizens(): Promise<number> {
    const remult = new Remult(this.#db)
    const appeals = (
      await remult.repo(Appeal).find({ where: { citizenId: null, docnetCitizenId: { $ne: null } } })
    ).filter((a) => a.citizenAssignedAt === null)
    if (appeals.length === 0) {
      return 0
    }

    const ids = [...new Set(appeals.map((a) => a.docnetCitizenId!))]
    const citizens = new Map(
      (await remult.repo(Citizen).find({ where: { docnetId: { $in: ids } } })).map((c) => [c.docnetId, c.id]),
    )
    let linked = 0
    for (const a of appeals) {
      const citizenId = citizens.get(a.docnetCitizenId!)
      if (citizenId !== undefined) {
        await remult.repo(Appeal).update(a.id, { citizenId })
        linked++
      }
    }

    return linked
  }

  /**
   * Saves executors, matching stored ones by DocNet ID: an executor already stored keeps its ID and gets the new
   * fields.
   */
  async saveExecutors(executors: ExecutorRecord[]): Promise<void> {
    if (executors.length === 0) {
      return
    }

    const importedAt = new Date()
    await this.#db.transaction(async (tx) => {
      await new Remult(tx)
        .repo(Executor)
        .upsert(executors.map((e) => ({ where: { docnetId: e.docnetId }, set: { ...e, importedAt } })))
    })
  }

  /** Returns the stored executors with the given DocNet IDs. */
  async executorsByDocnetIds(ids: number[]): Promise<StoredExecutor[]> {
    if (ids.length === 0) {
      return []
    }

    const found = await new Remult(this.#db).repo(Executor).find({ where: { docnetId: { $in: ids } } })
    return found.map((e) => ({
      id: e.id,
      docnetId: e.docnetId,
      docnetUserId: e.docnetUserId,
      fullName: e.fullName,
      shortName: e.shortName,
      positions: e.positions,
    }))
  }

  /** Assigns executors to the stored appeals that name a stored executor but have none yet. Returns how many. */
  async linkExecutors(): Promise<number> {
    const remult = new Remult(this.#db)
    const appeals = await remult.repo(Appeal).find({ where: { executorId: null, docnetExecutorId: { $ne: null } } })
    if (appeals.length === 0) {
      return 0
    }

    const ids = [...new Set(appeals.map((a) => a.docnetExecutorId!))]
    const executors = new Map(
      (await remult.repo(Executor).find({ where: { docnetId: { $in: ids } } })).map((e) => [e.docnetId, e.id]),
    )
    let linked = 0
    for (const a of appeals) {
      const executorId = executors.get(a.docnetExecutorId!)
      if (executorId !== undefined) {
        await remult.repo(Appeal).update(a.id, { executorId })
        linked++
      }
    }

    return linked
  }

  /** Returns Suplika's executor with this ID's DocNet ID, or undefined when there is none. */
  async executorDocnetId(executorId: string): Promise<number | undefined> {
    return (await new Remult(this.#db).repo(Executor).findId(executorId))?.docnetId
  }

  /** Stores a write's plan under its ID, unless one is already stored: a plan, once made, stays as it was. */
  async savePlan(id: string, appealId: string, expected: Record<string, unknown>): Promise<void> {
    const plans = new Remult(this.#db).repo(WritePlan)
    if ((await plans.findId(id)) === undefined) {
      await plans.insert({ id, appealId, expected, plannedAt: new Date() })
    }
  }

  /** Returns the write's plan, if one was stored. */
  async plan(id: string): Promise<{ appealId: string; expected: Record<string, unknown> } | undefined> {
    const p = await new Remult(this.#db).repo(WritePlan).findId(id)
    return p ? { appealId: p.appealId, expected: p.expected } : undefined
  }

  /** Returns the DocNet ID of the stored citizen with this Suplika ID, if there is one. */
  async citizenDocnetId(citizenId: string): Promise<number | undefined> {
    return (await new Remult(this.#db).repo(Citizen).findId(citizenId))?.docnetId
  }

  /** Returns the stored citizens with the given DocNet IDs. */
  async citizensByDocnetIds(ids: number[]): Promise<StoredCitizen[]> {
    if (ids.length === 0) {
      return []
    }

    const found = await new Remult(this.#db).repo(Citizen).find({ where: { docnetId: { $in: ids } } })
    return found.map((c) => ({ id: c.id, ...citizenFields(c) }))
  }

  /** Saves content under info.md5. Content already stored under that MD5 is kept as it is. */
  async storeFile(info: FileInfo, content: Buffer): Promise<void> {
    const repo = new Remult(this.#db).repo(StoredFile)
    if ((await repo.findId(info.md5)) != null) {
      return
    }

    await repo.insert({ md5: info.md5, size: info.size, contentType: info.contentType, content, storedAt: new Date() })
  }

  /** Returns the appeal with the given Suplika ID, or undefined when there is none. */
  async appeal(id: string): Promise<Appeal | undefined> {
    return (await new Remult(this.#db).repo(Appeal).findId(id)) ?? undefined
  }

  /** Returns the stored content with the given MD5, or undefined when there is none. */
  async file(md5: string): Promise<StoredFile | undefined> {
    return (await new Remult(this.#db).repo(StoredFile).findId(md5)) ?? undefined
  }

  /** Returns the text the given model read from the file with the given MD5, or undefined when it has not read it. */
  async ocrText(
    md5: string,
    model: string,
  ): Promise<{ text: string; recognizedAt: Date; instructions: string | null } | undefined> {
    const found = await new Remult(this.#db).repo(OcrText).findFirst({ md5, model })
    return found && { text: found.text, recognizedAt: found.recognizedAt, instructions: found.instructions }
  }

  /** Returns the corrected text of the file with the given MD5, or undefined when nobody corrected it. */
  async correctedText(md5: string): Promise<{ text: string; correctedAt: Date } | undefined> {
    const found = await new Remult(this.#db).repo(CorrectedText).findId(md5)
    return found ? { text: found.text, correctedAt: found.correctedAt } : undefined
  }

  /** Saves a file's corrected text, or with text undefined removes the correction. */
  async saveCorrectedText(md5: string, text: string | undefined): Promise<void> {
    const repo = new Remult(this.#db).repo(CorrectedText)
    if (text === undefined) {
      await repo.deleteMany({ where: { md5 } })
      return
    }
    await repo.upsert({ where: { md5 }, set: { text, correctedAt: new Date() } })
  }

  /** Saves the text a model read from a file, with the instructions it read by, replacing what it read before. */
  async saveOcrText(
    md5: string,
    model: string,
    text: string,
    recognizedAt: Date,
    instructions: string | null,
  ): Promise<void> {
    await new Remult(this.#db)
      .repo(OcrText)
      .upsert({ where: { md5, model }, set: { text, recognizedAt, instructions } })
  }
}

/** The citizen's fields that imports save and compare. */
export const citizenFieldNames = [
  'docnetId',
  'lastName',
  'firstName',
  'middleName',
  'fullName',
  'birthDate',
  'gender',
  'postalCode',
  'region',
  'locality',
  'district',
  'street',
  'building',
  'housing',
  'room',
  'address',
  'phones',
  'emails',
] as const satisfies (keyof CitizenRecord)[]

function citizenFields(c: Citizen): CitizenRecord {
  return Object.fromEntries(citizenFieldNames.map((k) => [k, c[k]])) as unknown as CitizenRecord
}

/**
 * Replaces the stored resolutions of the appeals that carry them with what DocNet has now. The tree is rebuilt from
 * DocNet's IDs: a delegation points at the executor entry it comes from, under Suplika's new IDs.
 */
async function replaceResolutions(remult: Remult, appeals: AppealRecord[]): Promise<void> {
  const withResolutions = appeals.filter((a) => a.resolutions !== undefined)
  if (withResolutions.length === 0) {
    return
  }

  const stored = await remult
    .repo(Appeal)
    .find({ where: { docnetId: { $in: withResolutions.map((a) => a.docnetId) } } })
  const appealIds = new Map(stored.map((a) => [a.docnetId, a.id]))
  const ids = [...appealIds.values()]
  await remult.repo(ResolutionExecutor).deleteMany({ where: { appealId: { $in: ids } } })
  await remult.repo(Resolution).deleteMany({ where: { appealId: { $in: ids } } })

  const personIds = [
    ...new Set(
      withResolutions.flatMap((a) =>
        a.resolutions!.flatMap((r) =>
          r.executors.flatMap((x) => (x.docnetPersonId === null ? [] : [x.docnetPersonId])),
        ),
      ),
    ),
  ]
  const people = new Map(
    personIds.length === 0
      ? []
      : (await remult.repo(Executor).find({ where: { docnetId: { $in: personIds } } })).map((e) => [e.docnetId, e.id]),
  )

  const resolutions: Partial<Resolution>[] = []
  const executors: Partial<ResolutionExecutor>[] = []
  for (const a of withResolutions) {
    const appealId = appealIds.get(a.docnetId)!
    // Every executor entry's new ID first, so delegations can point at them.
    const executorIds = new Map(a.resolutions!.flatMap((r) => r.executors.map((x) => [x.docnetId, uuidv7()])))
    a.resolutions!.forEach((r, position) => {
      const id = uuidv7()
      resolutions.push({
        id,
        appealId,
        parentExecutorId:
          r.docnetParentExecutorId === null ? null : (executorIds.get(r.docnetParentExecutorId) ?? null),
        position,
        state: r.state,
        text: r.text,
        executionTerm: r.executionTerm,
        signer: r.signer,
        signedAt: r.signedAt,
        madeAt: r.madeAt,
      })
      // The responsible executor first, then by role.
      const order = ['MAIN', 'COEXECUTOR', 'CONTROLLER', 'INFO']
      const rank = (x: ResolutionRecord['executors'][number]) =>
        (x.responsible ? 0 : 10) + (order.includes(x.role) ? order.indexOf(x.role) : order.length)
      ;[...r.executors]
        .sort((x, y) => rank(x) - rank(y))
        .forEach((x, i) =>
          executors.push({
            id: executorIds.get(x.docnetId)!,
            resolutionId: id,
            appealId,
            position: i,
            role: x.role,
            responsible: x.responsible,
            executorId: x.docnetPersonId === null ? null : (people.get(x.docnetPersonId) ?? null),
            unit: x.docnetPersonId === null ? x.name : null,
            state: x.state,
            executedAt: x.executedAt,
          }),
        )
    })
  }

  if (resolutions.length > 0) await remult.repo(Resolution).insert(resolutions)
  if (executors.length > 0) await remult.repo(ResolutionExecutor).insert(executors)
}

/**
 * Replaces the stored requests of the appeals that carry them with what DocNet has now, keeping the Suplika IDs of
 * those still there.
 */
async function replaceRequests(remult: Remult, appeals: AppealRecord[]): Promise<void> {
  const withRequests = appeals.filter((a) => a.requests !== undefined)
  if (withRequests.length === 0) return
  const ids = new Map(
    (await remult.repo(Appeal).find({ where: { docnetId: { $in: withRequests.map((a) => a.docnetId) } } })).map((a) => [
      a.docnetId,
      a.id,
    ]),
  )
  const requests = remult.repo(Request)
  const appealIds = [...ids.values()]
  const kept = new Map(
    (await requests.find({ where: { appealId: { $in: appealIds } } })).map((r) => [r.docnetId, r.id]),
  )
  await requests.deleteMany({ where: { appealId: { $in: appealIds } } })
  const rows = withRequests.flatMap((a) =>
    a.requests!.map((r, position) => ({
      ...r,
      id: kept.get(r.docnetId) ?? uuidv7(),
      appealId: ids.get(a.docnetId)!,
      position,
    })),
  )
  if (rows.length > 0) await requests.insert(rows)
}
