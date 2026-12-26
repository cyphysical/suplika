import { Conn, type Row } from './unitybase/index.js'
import type { DocnetConfig } from './appeals.js'

/** An executor's role in a resolution, as DocNet's execRole names it. */
export type ExecRole = 'MAIN' | 'COEXECUTOR' | 'CONTROLLER' | 'INFO'

export const execRoles: readonly ExecRole[] = ['MAIN', 'COEXECUTOR', 'CONTROLLER', 'INFO']

/** A draft resolution to create on an appeal. */
export interface DraftResolution {
  /** The appeal's DocNet ID. */
  appealId: number
  text: string
  /** A day as YYYY-MM-DD, in Kyiv. */
  executionTerm: string
  /** People by their DocNet employee ID (org_employee); exactly one responsible. */
  executors: { employeeId: number; role: ExecRole; responsible: boolean }[]
}

/** What creating a draft resolution did. */
export interface CreatedResolution {
  /** The new resolution's DocNet ID; it is in state NEW, unsigned. */
  resolutionId: number
  /** Whether DocNet kept the responsible mark; false when it could not be set. */
  responsibleSet: boolean
}

/** An appeal's classification as DocNet keeps it, by the classifier's codes. */
export interface Classification {
  /** The DocNet ID of the appeal. */
  appealId: number
  /** The group of questions' code, such as «030». */
  groupCode: string
  /** The main question's code within the group, such as «0301». */
  questionCode: string
  /** A new «Короткий зміст», which starts with the chosen subtopic; undefined keeps the current one. */
  summary?: string
}

/** A write DocNet refused, or one the appeal's state does not allow; the message says why, in Ukrainian. */
export class DocnetWriteError extends Error {
  override name = 'DocnetWriteError'
}

/**
 * Writes to Megapolis.DocNet: kept apart from DocnetClient, which only reads, so that every write is in one place. It
 * uses DocNet's own methods the way DocNet's own windows do (2026-12-26). It takes all its settings from the caller.
 */
export class DocnetWriter {
  readonly #conn: Conn

  constructor(config: DocnetConfig) {
    this.#conn = new Conn(config)
  }

  /**
   * Creates an unsigned draft resolution (state NEW) on the appeal, the way DocNet's batch resolution window does:
   * a temporary resolution holds the executors, and createResolutionProjects makes the draft from it. The signer is
   * whoever considers the appeal; the maker is the integration account's own post. The person who signs does so in
   * DocNet. Throws a DocnetWriteError when the appeal is not under consideration or a person has no post.
   */
  async createDraft(draft: DraftResolution, signal?: AbortSignal): Promise<CreatedResolution> {
    if (draft.executors.length === 0) throw new DocnetWriteError('Резолюція має назвати виконавця')
    const term = kyivMidnight(draft.executionTerm)

    const task = (
      await this.#conn
        .repository('doc_considerationtask')
        .attrs('ID', 'orgUnitID', 'orgUnitEOSID', 'mi_wfState')
        .where('docID', 'equal', draft.appealId)
        .where('isMainTask', 'equal', true)
        .select(signal)
    ).find((t) => t.mi_wfState === 'ONCONSIDERATION')
    if (task === undefined) {
      throw new DocnetWriteError('Звернення в DocNet не на розгляді: резолюцію до нього вже не створити')
    }
    const signer = (task.orgUnitEOSID as number | null) ?? (await this.#permanentIn(Number(task.orgUnitID), signal))
    if (signer === undefined) throw new DocnetWriteError('У DocNet не знайдено, хто розглядає звернення')
    const maker = (await this.#ownPost(signal)) ?? signer

    const posts = await Promise.all(
      draft.executors.map(async (x) => {
        const post = await this.#postOf(x.employeeId, signal)
        if (post === undefined) {
          throw new DocnetWriteError(`Виконавець ${x.employeeId} не має чинної посади в DocNet`)
        }
        return { ...x, ...post }
      }),
    )

    const before = new Set((await this.#resolutionsOn(draft.appealId, signal)).map((r) => r.ID))
    const added = await this.#conn.run(
      { entity: 'doc_resolution', method: 'addnew', fieldList: ['ID', 'forMyControl'] },
      signal,
    )
    const [fakeId, forMyControl] = added.resultData?.data?.[0] ?? []
    if (typeof fakeId !== 'number') throw new DocnetWriteError('DocNet не видав ID для нової резолюції')

    let created = false
    try {
      await this.#conn.run(
        {
          entity: 'doc_resolution',
          method: 'insert',
          alsNeed: false,
          fakeExecItemID: true,
          fieldList: ['ID'],
          execParams: {
            ID: fakeId,
            docID: draft.appealId,
            resType: 'SIMPLE',
            taskType: 'ONDATE',
            signerID: signer,
            makerID: maker,
          },
        },
        signal,
      )
      for (const x of posts) {
        await this.#conn.run(
          {
            entity: 'doc_executor',
            method: 'insert',
            fieldList: ['ID'],
            execParams: {
              execItemID: fakeId,
              orgUnitID: x.staffUnitId,
              orgUnitEOSID: x.postId,
              execRole: x.role,
              respForExecItem: x.responsible,
            },
          },
          signal,
        )
      }
      await this.#conn.run(
        {
          entity: 'doc_resolution',
          method: 'createResolutionProjects',
          execParams: {
            fakeExecItemID: fakeId,
            createForDelegation: false,
            documentIDsDataArray: JSON.stringify([{ docID: draft.appealId, considerationTaskID: task.ID }]),
            executionTerm: term,
            shortText: draft.text,
            taskType: 'ONDATE',
            forMyControl: !!forMyControl,
          },
        },
        signal,
      )
      created = true
    } finally {
      // createResolutionProjects removes the temporary resolution itself; it is only left after a failure.
      if (!created) {
        await this.#conn
          .run({ entity: 'doc_resolution', method: 'delete', fakeExecItemID: true, execParams: { ID: fakeId } }, signal)
          .catch(() => undefined)
      }
    }

    const made = (await this.#resolutionsOn(draft.appealId, signal)).find(
      (r) => !before.has(r.ID) && r.mi_wfState === 'NEW' && r.considerationTaskID === task.ID,
    )
    if (made === undefined) throw new DocnetWriteError('DocNet не показав створену резолюцію')
    const resolutionId = Number(made.ID)

    return { resolutionId, responsibleSet: await this.#markResponsible(resolutionId, posts, signal) }
  }

  /**
   * DocNet's createResolutionProjects drops the responsible mark (seen 2026-12-26), so it is set again on the draft's
   * executor. Returns whether the draft has it.
   */
  async #markResponsible(
    resolutionId: number,
    posts: { postId: number; staffUnitId: number; responsible: boolean }[],
    signal?: AbortSignal,
  ): Promise<boolean> {
    const wanted = posts.find((p) => p.responsible)
    if (wanted === undefined) return true
    const executors = await this.#conn
      .repository('doc_executor')
      .attrs('ID', 'orgUnitID', 'orgUnitEOSID', 'respForExecItem', 'mi_modifyDate')
      .where('execItemID', 'equal', resolutionId)
      .select(signal)
    const x =
      executors.find((e) => e.orgUnitEOSID === wanted.postId) ??
      executors.find((e) => e.orgUnitID === wanted.staffUnitId)
    if (x === undefined) return false
    if (x.respForExecItem) return true
    try {
      await this.#conn.run(
        {
          entity: 'doc_executor',
          method: 'update',
          fieldList: ['ID'],
          execParams: { ID: x.ID, respForExecItem: true, mi_modifyDate: x.mi_modifyDate },
        },
        signal,
      )
    } catch {
      return false
    }
    const after = await this.#conn
      .repository('doc_executor')
      .attrs('ID', 'respForExecItem')
      .where('ID', 'equal', x.ID)
      .select(signal)
    return !!after[0]?.respForExecItem
  }

  /**
   * Sets the appeal's group of questions (applTheme) and main question (docThemeID), and «Короткий зміст» if given,
   * the way DocNet's appeal card does: the main question also replaces the previous main one in the appeal's list of
   * questions (docThemeManyID). The appeal is locked for the update, as DocNet's card locks it while editing. Throws a
   * DocnetWriteError when a code is unknown, the question is not in the group, or someone is editing the appeal.
   */
  async setClassification(c: Classification, signal?: AbortSignal): Promise<void> {
    const [groups, questions, appeals] = await Promise.all([
      this.#conn.repository('doc_themegroup').attrs('ID').where('code', 'equal', c.groupCode).select(signal),
      this.#conn
        .repository('doc_theme')
        .attrs('ID', 'themeGroupID')
        .where('code', 'equal', c.questionCode)
        .where('entity', 'like', 'doc_appldoc')
        .select(signal),
      this.#conn
        .repository('doc_appldoc')
        .attrs('ID', 'docThemeID', 'docThemeManyID', 'mi_modifyDate')
        .where('ID', 'equal', c.appealId)
        .select(signal),
    ])
    const group = groups[0]?.ID
    if (typeof group !== 'number') throw new DocnetWriteError(`У DocNet немає групи питань з кодом ${c.groupCode}`)
    const question = questions[0]
    if (typeof question?.ID !== 'number') {
      throw new DocnetWriteError(`У DocNet немає питання звернень з кодом ${c.questionCode}`)
    }
    if (question.themeGroupID !== group) {
      throw new DocnetWriteError(`Питання ${c.questionCode} не належить до групи ${c.groupCode}`)
    }
    const appeal = appeals[0]
    if (appeal === undefined) throw new DocnetWriteError('Звернення в DocNet не знайдено або немає доступу')

    const previous = typeof appeal.docThemeID === 'number' ? appeal.docThemeID : undefined
    const others = String(appeal.docThemeManyID ?? '')
      .split(',')
      .map(Number)
      .filter((id) => id > 0 && id !== previous && id !== question.ID)
    const lock = { entity: 'doc_appldoc', lockType: 'Temp', ID: c.appealId }

    try {
      await this.#conn.run({ ...lock, method: 'lock' }, signal)
    } catch (err) {
      throw new DocnetWriteError(
        `DocNet не дав заблокувати звернення для зміни; можливо, його картку зараз редагують: ${(err as Error).message}`,
      )
    }
    try {
      await this.#conn.run(
        {
          entity: 'doc_appldoc',
          method: 'update',
          fieldList: ['ID'],
          execParams: {
            ID: c.appealId,
            applTheme: group,
            docThemeID: question.ID,
            docThemeManyID: [question.ID, ...others].join(','),
            ...(c.summary === undefined ? {} : { shortText: c.summary }),
            mi_modifyDate: appeal.mi_modifyDate,
          },
        },
        signal,
      )
    } catch (err) {
      throw new DocnetWriteError(`DocNet не прийняв класифікацію: ${(err as Error).message}`)
    } finally {
      await this.#conn.run({ ...lock, method: 'unlock' }, signal).catch(() => {})
    }
  }

  #resolutionsOn(appealId: number, signal?: AbortSignal): Promise<Row[]> {
    return this.#conn
      .repository('doc_resolution')
      .attrs('ID', 'mi_wfState', 'considerationTaskID')
      .where('docID', 'equal', appealId)
      .select(signal)
  }

  /** The person's current permanent post: their place on the staff and the staff unit it is in. */
  async #postOf(
    employeeId: number,
    signal?: AbortSignal,
  ): Promise<{ postId: number; staffUnitId: number } | undefined> {
    const rows = await this.#conn
      .repository('org_employeeonstaff')
      .attrs('ID', 'staffUnitID', 'employeeOnStaffType', 'mi_dateTo')
      .where('employeeID', 'equal', employeeId)
      .select(signal)
    const now = Date.now()
    const post = rows.find((r) => r.employeeOnStaffType === 'PERMANENT' && Date.parse(String(r.mi_dateTo)) > now)
    return post && { postId: Number(post.ID), staffUnitId: Number(post.staffUnitID) }
  }

  /** Who permanently holds the staff unit now. */
  async #permanentIn(staffUnitId: number, signal?: AbortSignal): Promise<number | undefined> {
    const rows = await this.#conn
      .repository('org_employeeonstaff')
      .attrs('ID', 'employeeOnStaffType', 'mi_dateTo')
      .where('staffUnitID', 'equal', staffUnitId)
      .select(signal)
    const now = Date.now()
    const post = rows.find((r) => r.employeeOnStaffType === 'PERMANENT' && Date.parse(String(r.mi_dateTo)) > now)
    return post && Number(post.ID)
  }

  /** The integration account's own permanent post, which DocNet records as the maker. */
  async #ownPost(signal?: AbortSignal): Promise<number | undefined> {
    const users = await this.#conn
      .repository('uba_user')
      .attrs('ID')
      .where('name', 'equal', this.#conn.user)
      .select(signal)
    if (users.length === 0) return undefined
    const rows = await this.#conn
      .repository('org_employeeonstaff')
      .attrs('ID', 'employeeOnStaffType')
      .where('userID', 'equal', users[0]!.ID)
      .select(signal)
    const post = rows.find((r) => r.employeeOnStaffType === 'PERMANENT')
    return post && Number(post.ID)
  }
}

/** Midnight in Kyiv of a day given as YYYY-MM-DD, as an ISO time: how DocNet's date fields store a term. */
export function kyivMidnight(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) {
    throw new DocnetWriteError(`Термін має бути датою у вигляді РРРР-ММ-ДД, а не «${day}»`)
  }
  const utcMidnight = new Date(`${day}T00:00:00Z`)
  // Kyiv's offset on that day, from how the time zone shows UTC midnight.
  const shown = new Date(utcMidnight.toLocaleString('en-US', { timeZone: 'Europe/Kyiv' }))
  const utcShown = new Date(utcMidnight.toLocaleString('en-US', { timeZone: 'UTC' }))
  const offset = shown.getTime() - utcShown.getTime()
  return new Date(utcMidnight.getTime() - offset).toISOString()
}
