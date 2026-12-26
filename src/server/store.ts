import { Remult, type ClassType, type DataProvider } from 'remult'
import { Appeal } from '../shared/Appeal.js'
import { Citizen } from '../shared/Citizen.js'
import { Executor } from '../shared/Executor.js'
import { Resolution, ResolutionExecutor } from '../shared/Resolution.js'
import {
  ResolutionDraft,
  defaultResolutionText,
  defaultTerm,
  resolutionRoles,
  type DraftExecutor,
  type DraftInput,
} from '../shared/ResolutionDraft.js'
import { v7 as uuidv7 } from 'uuid'
import type { UIMessage } from 'ai'
import { AssistantChat } from './AssistantChat.js'
import { OcrText } from './OcrText.js'
import { CorrectedText } from './CorrectedText.js'
import { StoredFile } from './StoredFile.js'

/** The entities whose tables the store needs. */
export const entities = [
  Appeal,
  Citizen,
  Executor,
  Resolution,
  ResolutionExecutor,
  ResolutionDraft,
  StoredFile,
  AssistantChat,
  OcrText,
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
  /** Every resolution on the appeal, in DocNet's order; undefined to keep the stored ones. */
  resolutions?: ResolutionRecord[]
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

  /** Creates the tables and columns the entities need and the database does not have yet. Drops nothing. */
  async ensureSchema(): Promise<void> {
    const remult = new Remult(this.#db)
    // Every entity in entities, so a new one gets its table without being listed twice.
    await this.#db.ensureSchema?.(entities.map((e: ClassType<unknown>) => remult.repo(e).metadata))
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
        ...new Set(appeals.flatMap((a) => (a.docnetExecutorId === null ? [] : [a.docnetExecutorId]))),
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
          },
        })),
      )
      await replaceResolutions(remult, appeals)

      // An executor assigned in Suplika is done with once DocNet names the same person.
      for (const a of await remult.repo(Appeal).find({
        where: { docnetId: { $in: appeals.map((x) => x.docnetId) }, assignedExecutorId: { $ne: null } },
      })) {
        if (a.assignedExecutorId === a.executorId) {
          await remult.repo(Appeal).update(a.id, { assignedExecutorId: null, executorAssignedAt: null })
        }
      }
    })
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
      await remult.repo(ResolutionDraft).deleteMany({ where: { appealId: { $in: doomed.map((a) => a.id) } } })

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
      // Drafts lose them; a draft left with nobody goes, and the appeal's assignment follows what remains.
      const gone = new Set(ids)
      for (const d of await remult.repo(ResolutionDraft).find()) {
        const left = d.executors.filter((x) => !gone.has(x.executorId))
        if (left.length === d.executors.length) continue
        const draft = left.length === 0 ? null : { ...d, executors: withResponsible(left) }
        if (draft === null) await remult.repo(ResolutionDraft).delete(d.id)
        else await remult.repo(ResolutionDraft).update(d.id, { executors: draft.executors })
        await syncAssignment(remult, d.appealId, draft)
      }
      await remult.repo(Appeal).updateMany({
        where: { assignedExecutorId: { $in: ids } },
        set: { assignedExecutorId: null, executorAssignedAt: null },
      })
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

  /** Returns the stored citizens with the given DocNet IDs. */
  async citizensByDocnetIds(ids: number[]): Promise<StoredCitizen[]> {
    if (ids.length === 0) {
      return []
    }

    const found = await new Remult(this.#db).repo(Citizen).find({ where: { docnetId: { $in: ids } } })
    return found.map((c) => ({ id: c.id, ...citizenFields(c) }))
  }

  /**
   * Assigns the citizen with Suplika ID citizenId to the appeal with Suplika ID appealId. Assigning the citizen DocNet
   * links it to clears the record of a change made in Suplika; any other citizen is recorded as one. Throws when
   * either is not stored.
   */
  async assignCitizen(appealId: string, citizenId: string): Promise<void> {
    const remult = new Remult(this.#db)
    const appeal = await remult.repo(Appeal).findId(appealId)
    const citizen = await remult.repo(Citizen).findId(citizenId)
    if (appeal == null) throw new Error('Звернення не знайдено')
    if (citizen == null) throw new Error('Громадянина не знайдено')

    const docnets = citizen.docnetId === appeal.docnetCitizenId
    await remult.repo(Appeal).update(appealId, { citizenId, citizenAssignedAt: docnets ? null : new Date() })
  }

  /**
   * Assigns the executor with Suplika ID executorId to the appeals with these Suplika IDs, in Suplika only, as the
   * responsible executor of each appeal's draft resolution: an appeal without a draft gets one with the default text
   * and term, unless DocNet already names that person. Null deletes the drafts. Returns how many appeals changed.
   * Throws when the executor is not stored.
   */
  async assignExecutor(appealIds: string[], executorId: string | null): Promise<number> {
    const remult = new Remult(this.#db)
    if (executorId !== null && (await remult.repo(Executor).findId(executorId)) == null) {
      throw new Error('Виконавця не знайдено')
    }

    let changed = 0
    await this.#db.transaction(async (tx) => {
      const remult = new Remult(tx)
      const drafts = remult.repo(ResolutionDraft)
      for (const a of await remult.repo(Appeal).find({ where: { id: { $in: appealIds } } })) {
        const draft = await drafts.findFirst({ appealId: a.id })
        if (executorId === null) {
          if (draft === undefined && a.assignedExecutorId === null) continue
          if (draft) await drafts.delete(draft.id)
          await syncAssignment(remult, a.id, null)
        } else if (draft) {
          if (draft.executors.find((x) => x.responsible)?.executorId === executorId) continue
          const executors = withResponsible([
            { executorId, role: 'MAIN', responsible: true },
            ...draft.executors.filter((x) => x.executorId !== executorId && !x.responsible),
          ])
          const saved = await drafts.update(draft.id, { executors, updatedAt: new Date() })
          await syncAssignment(remult, a.id, saved)
        } else {
          if (executorId === a.executorId) {
            if (a.assignedExecutorId === null) continue
            await syncAssignment(remult, a.id, null)
          } else {
            const now = new Date()
            const saved = await drafts.insert({
              appealId: a.id,
              text: defaultResolutionText,
              executionTerm: defaultTerm(now),
              executors: [{ executorId, role: 'MAIN', responsible: true }],
              createdAt: now,
              updatedAt: now,
            })
            await syncAssignment(remult, a.id, saved)
          }
        }
        changed++
      }
    })

    return changed
  }

  /**
   * Writes the appeal's draft resolution, in Suplika only, replacing the one it has: an empty text and a missing term
   * take the defaults, and with nobody marked responsible the first main executor is. Its responsible executor becomes
   * the appeal's assigned executor. Throws a DraftError naming what is wrong.
   */
  async saveResolutionDraft(appealId: string, input: DraftInput): Promise<ResolutionDraft> {
    const remult = new Remult(this.#db)
    if ((await remult.repo(Appeal).findId(appealId)) == null) throw new DraftError('Звернення не знайдено')
    const executors = checkExecutors(input.executors)
    const known = await remult.repo(Executor).find({ where: { id: { $in: executors.map((x) => x.executorId) } } })
    const missing = executors.filter((x) => !known.some((k) => k.id === x.executorId))
    if (missing.length > 0) {
      throw new DraftError(`Виконавців не знайдено: ${missing.map((x) => x.executorId).join(', ')}`)
    }
    const term = input.executionTerm?.trim() || defaultTerm()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(term) || Number.isNaN(Date.parse(term))) {
      throw new DraftError(`Термін має бути датою у вигляді РРРР-ММ-ДД, а не «${term}»`)
    }

    let saved: ResolutionDraft | undefined
    await this.#db.transaction(async (tx) => {
      const remult = new Remult(tx)
      const drafts = remult.repo(ResolutionDraft)
      const now = new Date()
      const fields = {
        text: input.text?.trim() || defaultResolutionText,
        executionTerm: term,
        executors,
        updatedAt: now,
      }
      const old = await drafts.findFirst({ appealId })
      saved = old ? await drafts.update(old.id, fields) : await drafts.insert({ appealId, ...fields, createdAt: now })
      await syncAssignment(remult, appealId, saved)
    })

    return saved!
  }

  /** Deletes the appeal's draft resolution and the assignment it made. Returns whether there was one. */
  async deleteResolutionDraft(appealId: string): Promise<boolean> {
    let had = false
    await this.#db.transaction(async (tx) => {
      const remult = new Remult(tx)
      const draft = await remult.repo(ResolutionDraft).findFirst({ appealId })
      had = draft !== undefined
      if (draft) await remult.repo(ResolutionDraft).delete(draft.id)
      await syncAssignment(remult, appealId, null)
    })

    return had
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

/** A draft resolution that cannot be saved as written; its message says why, for a person or the assistant. */
export class DraftError extends Error {
  override name = 'DraftError'
}

/** Checks the executors of a draft and puts the responsible one first; see withResponsible. */
function checkExecutors(executors: DraftExecutor[]): DraftExecutor[] {
  if (!Array.isArray(executors) || executors.length === 0) throw new DraftError('Резолюція має назвати виконавця')
  const seen = new Set<string>()
  for (const x of executors) {
    if (!resolutionRoles.includes(x.role)) {
      throw new DraftError(`Невідома роль «${String(x.role)}»: можливі ${resolutionRoles.join(', ')}`)
    }
    if (seen.has(x.executorId)) throw new DraftError('Кожен виконавець може бути названий лише раз')
    seen.add(x.executorId)
  }
  if (executors.filter((x) => x.responsible).length > 1) throw new DraftError('Відповідальним може бути лише один')

  return withResponsible(
    executors.map((x) => ({ executorId: x.executorId, role: x.role, responsible: !!x.responsible })),
  )
}

/**
 * The executors with exactly one responsible, put first: the one marked, else the first main executor, else the first
 * of them. Someone only kept informed or controlling can still be marked, as in DocNet.
 */
function withResponsible(executors: DraftExecutor[]): DraftExecutor[] {
  const marked = executors.find((x) => x.responsible) ?? executors.find((x) => x.role === 'MAIN') ?? executors[0]!
  return [
    { ...marked, responsible: true },
    ...executors.filter((x) => x !== marked).map((x) => ({ ...x, responsible: false })),
  ]
}

/**
 * Makes the appeal's assigned executor the draft's responsible one, or none without a draft or when DocNet already
 * names that person.
 */
async function syncAssignment(remult: Remult, appealId: string, draft: ResolutionDraft | null): Promise<void> {
  const appeal = await remult.repo(Appeal).findId(appealId)
  if (appeal == null) return
  const responsible = draft?.executors.find((x) => x.responsible)?.executorId ?? null
  const assigned = responsible === appeal.executorId ? null : responsible
  if (assigned === appeal.assignedExecutorId) return
  await remult
    .repo(Appeal)
    .update(appealId, { assignedExecutorId: assigned, executorAssignedAt: assigned === null ? null : new Date() })
}
