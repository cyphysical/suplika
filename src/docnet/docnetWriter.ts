import { Conn, setDocument, type Row } from './unitybase/index.js'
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

/** A citizen to link to an appeal, by DocNet's IDs, with optional corrections by the lists' codes. */
export interface CitizenLink {
  appealId: number
  personId: number
  /** A «Категорія» code, such as «7.13», to use instead of the one on the person's card. */
  categoryCode?: string
  /** A «Соціальний стан» code, such as «8.1», to use instead of the one on the person's card. */
  socialStatusCode?: string
}

/** The appeal's address fields, as DocNet's card copies them (addrDetailsAttributeList). */
const addressAttrs = [
  'indexNumber',
  'localityAddress',
  'district',
  'streetType',
  'streetName',
  'numBuilding',
  'numHousing',
  'roomType',
  'roomNumber',
] as const

/**
 * The repeat mark DocNet's card gives an appeal whose citizen has earlier appeals (setValueForQueryMark): «Повторне»
 * (REPEAT1) unless the latest earlier one came through a different correspondent, which makes it «Дублетне» (REPEAT2).
 */
export function repeatCode(coverCorrespID: unknown, previous: Row[]): string {
  let code: string
  if (coverCorrespID) {
    code = previous[0]!.coverCorrespID === coverCorrespID ? 'REPEAT1' : 'REPEAT2'
  } else {
    code = previous[0]!.coverCorrespID ? 'REPEAT2' : 'REPEAT1'
  }
  return previous.length > 1 && previous[0]!.coverCorrespID !== previous[1]!.coverCorrespID ? 'REPEAT1' : code
}

/** A write DocNet refused, or one the appeal's state does not allow; the message says why, in Ukrainian. */
/** A request to a provider as Suplika creates it in DocNet: an unsigned outgoing document about an appeal. */
export interface ProviderRequestDraft {
  appealId: number
  /** The provider: an organization in DocNet's directory. */
  providerId: number
  /** The executor who prepared it: a person in DocNet; their post and department become the document's. */
  executorId: number
  /** The letter, as PDF. */
  pdf: Uint8Array
  fileName: string
  /** The short note DocNet shows for the document, as the department writes it: «запит П-7». */
  note: string
  /** The letter's pages. */
  pages: number
}

/** What a request's plan records: the appeal's state and the outgoing documents about it. */
export interface ExpectedRequests {
  appealState: string
  outgoingIds: number[]
}

/** DocNet's document kind of the department's requests to providers, «Запит до операторів ЗВГ». */
const requestKind = '02out_zvg'

/** DocNet's delivery ways for a request: СЕВ ОВВ, or post. */
const deliveryWays = { govUA: '0025', MAIL: '0003' } as const

export class DocnetWriteError extends Error {
  override name = 'DocnetWriteError'
}

/**
 * A write refused because DocNet changed since the write was planned: someone else changed the fields it would set, or
 * the appeal's resolutions. Nothing was written; the message names what changed.
 */
export class DocnetConflictError extends DocnetWriteError {
  override name = 'DocnetConflictError'
}

/**
 * What a write expects DocNet to still hold, read when the write was planned: the appeal's values of the fields it
 * sets, by attribute. The write compares them again with DocNet under the lock and refuses if any differ.
 */
export type Expected = Record<string, unknown>

/** What a draft resolution expects: the appeal's resolutions when it was planned. */
export interface ExpectedResolutions {
  resolutionIds: number[]
}

/** The appeal's attributes a classification sets; «Короткий зміст» only when it changes. */
export function classificationAttrs(c: { summary?: string }): string[] {
  return ['applTheme', 'docThemeID', 'docThemeManyID', ...(c.summary === undefined ? [] : ['shortText'])]
}

/**
 * What registering an appeal depends on: its state, and the fields the person checked before registering it. Registering
 * sets none of them, but registering after someone changed them would register something nobody here reviewed.
 */
export const registrationAttrs = ['mi_wfState', 'personID', 'applTheme', 'docThemeID', 'shortText', 'applTypeID']

/** The appeal's attributes linking a citizen sets, as DocNet's card does. */
export const citizenLinkAttrs = [
  'personID',
  'lastName',
  'firstName',
  'middleName',
  'sexType',
  'socialstatusID',
  'categoryID',
  'workPlacePos',
  'regionID',
  'classID',
  'indexNumber',
  'localityAddress',
  'district',
  'streetType',
  'streetName',
  'numBuilding',
  'numHousing',
  'roomType',
  'roomNumber',
  'phoneNumber',
  'emailAddress',
  'queryMarkID',
  'previousAppealID',
]

/** The department's names for the attributes a conflict can name; the rest are the citizen's name or address. */
const attrNames: Record<string, string> = {
  mi_wfState: 'стан',
  applTypeID: 'тип звернення',
  applTheme: 'група питань',
  docThemeID: 'основне питання',
  docThemeManyID: 'питання',
  shortText: 'короткий зміст',
  personID: 'громадянин',
  categoryID: 'категорія',
  socialstatusID: 'соціальний стан',
  workPlacePos: 'місце роботи',
  queryMarkID: 'повторність',
  previousAppealID: 'попереднє звернення',
  lastName: 'ПІБ',
  firstName: 'ПІБ',
  middleName: 'ПІБ',
  sexType: 'стать',
  phoneNumber: 'телефон',
  emailAddress: 'email',
}

/** The attributes whose values differ, by the department's names, each once. */
export function changedAttrs(expected: Expected, now: Expected): string[] {
  const norm = (v: unknown) => (v === undefined || v === '' ? null : v)
  const changed = Object.keys(expected).filter(
    (k) => JSON.stringify(norm(expected[k])) !== JSON.stringify(norm(now[k])),
  )
  return [...new Set(changed.map((k) => attrNames[k] ?? 'адреса'))]
}

/**
 * The fields DocNet's own form asks back when it saves a new outgoing document (its request, read 2026-12-26). DocNet's
 * save handlers read some of them: with only ID asked back, the insert failed with an unexplained HTTP 500, and with
 * these it succeeds.
 */
const outdocInsertFields = [
  'ID',
  'mi_owner',
  'document',
  'draftNumber',
  'regNumber',
  'regDate',
  'blankNumber',
  'recStageTemplateType',
  'regType',
  'docJournalVolumeID',
  'docTemplateID',
  'accessLevelID',
  'withExecution',
  'createdID',
  'respDepartmentID',
  'location',
  'docDeliveryWayID',
  'codeDKYD',
  'linkType',
  'toDocumentID',
  'toDocumentID.mi_unityEntity',
  'toDocumentItemID',
  'toDocumentResolutionItemID',
  'toDocumentExecutor',
  'docThemeID',
  'signerID',
  'makeDepartmentID',
  'makeExecutorID',
  'makeExecutorID.staffUnitID',
  'incDocNumberAndDate',
  'textCaption',
  'shortText',
  'content',
  'notes',
  'sheets',
  'pages',
  'copies',
  'applications',
  'docType',
  'urgent',
  'controlLevel',
  'executionTerm',
  'predictionTerm',
  'isDispKind',
  'isAddRespRow',
  'isDispTitle',
  'shortTextFontSize',
  'isDispLinks',
  'documentLang',
  'allowManualAttach',
  'archFileID',
  'archVolumeID',
  'archPage',
  'copiesAmount',
  'copiesNumbers',
  'copiesSheetsNumber',
  'referReason',
  'caption',
  'mi_wfState',
  'mi_wfState.name',
  'version',
  'desiredRegDate',
  'receiverList',
  'docKindID',
  'docKindID.autoFillAttrs',
  'docKindID.isNeedSignForResolution',
  'docKindID.generatePDFFunction',
  'docKindID.needCorrection',
  'docKindID.recStageTemplateID',
  'docKindID.stateMachineName',
  'docKindID.createType',
  'docKindID.documentTemplates',
  'approvalResult',
  'mi_modifyDate',
  'mi_createDate',
]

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
  /** Reads the appeal's current values of these attributes, as a write's plan records them. */
  async snapshot(appealId: number, attrs: string[], signal?: AbortSignal): Promise<Expected> {
    const rows = await this.#conn
      .repository('doc_appldoc')
      .attrs('ID', ...attrs)
      .where('ID', 'equal', appealId)
      .select(signal)
    if (rows[0] === undefined) throw new DocnetWriteError('Звернення в DocNet не знайдено або немає доступу')
    return Object.fromEntries(attrs.map((a) => [a, rows[0]![a] ?? null]))
  }

  /** Reads the appeal's state and the outgoing documents about it, as a request's plan records them. */
  async requestsSnapshot(appealId: number, signal?: AbortSignal): Promise<ExpectedRequests> {
    const { mi_wfState } = await this.snapshot(appealId, ['mi_wfState'], signal)
    return { appealState: String(mi_wfState), outgoingIds: await this.#outgoingAbout(appealId, signal) }
  }

  /**
   * Creates a request to a provider about the appeal as an unsigned outgoing document (state NEW), filled as the
   * department's own requests are (2026-12-26): kind «Запит до операторів ЗВГ», the year's journal, linked to the
   * appeal, made by the executor's post and department, the letter as its file, and the provider as its addressee, sent
   * the way the department last sent this provider a request (СЕВ ОВВ or post; post if never). The executor sends it
   * for signing in DocNet, which registers and sends it once signed. Refuses if the appeal's state or its outgoing
   * documents changed since the plan. Returns the draft's number DocNet gives before registration.
   */
  async createRequest(
    draft: ProviderRequestDraft,
    expected: ExpectedRequests,
    signal?: AbortSignal,
  ): Promise<{ draftNumber?: string; sentBy: 'govUA' | 'MAIL' }> {
    const now = await this.requestsSnapshot(draft.appealId, signal)
    if (now.appealState !== expected.appealState) {
      throw new DocnetConflictError(
        'У DocNet стан звернення змінився після того, як запит було підготовлено; нічого не створено',
      )
    }
    if (JSON.stringify(now.outgoingIds) !== JSON.stringify(expected.outgoingIds)) {
      throw new DocnetConflictError(
        'У DocNet до звернення з’явився чи зник вихідний документ після того, як запит було підготовлено; перегляньте їх і підготуйте запит ще раз',
      )
    }

    const kindId = await this.#idByCode('doc_kind', requestKind, 'виду документа', signal)
    const [latest] = await this.#conn
      .repository('doc_outdoc')
      .attrs('docJournalVolumeID')
      .where('docKindID', 'equal', kindId)
      .orderByDesc('ID')
      .limit(1)
      .select(signal)
    if (!latest?.docJournalVolumeID) throw new DocnetWriteError('У DocNet не знайдено журналу для запитів')

    const post = await this.#postOf(draft.executorId, signal)
    if (post === undefined) throw new DocnetWriteError('Виконавець не має чинної посади в DocNet')
    const department = await this.#departmentOf(post.staffUnitId, signal)

    const [provider] = await this.#conn
      .repository('cdn_organization')
      .attrs('ID', 'name', 'fullName', 'addrText')
      .where('ID', 'equal', draft.providerId)
      .select(signal)
    if (provider === undefined) throw new DocnetWriteError('Постачальника не знайдено в довіднику DocNet')
    const providerName = String(provider.fullName || provider.name || '')
    const [last] = await this.#conn
      .repository('doc_addresses')
      .attrs('sendingType')
      .where('correspID', 'equal', draft.providerId)
      .where('docID.docKindID', 'equal', kindId)
      .orderByDesc('ID')
      .limit(1)
      .select(signal)
    const sentBy = last?.sendingType === 'govUA' ? 'govUA' : 'MAIL'
    const wayId = await this.#idByCode('doc_deliveryway', deliveryWays[sentBy], 'способу надсилання', signal)

    const added = await this.#conn.run({ entity: 'doc_outdoc', method: 'addnew', fieldList: ['ID', 'caption'] }, signal)
    const [id, caption] = added.resultData?.data?.[0] ?? []
    if (typeof id !== 'number') throw new DocnetWriteError('DocNet не видав ID для нового вихідного документа')

    let document: string
    try {
      // Uploaded under an ASCII name, which DocNet stores the file by, as every letter it holds is stored; the letter
      // keeps its own name as the original one, as theirs do.
      const meta = JSON.parse(
        await setDocument(
          this.#conn,
          { entity: 'doc_outdoc', attribute: 'document', id, origName: `${id}.pdf` },
          draft.pdf,
          signal,
        ),
      ) as Record<string, unknown>
      document = JSON.stringify({ ...meta, origName: draft.fileName })
    } catch (err) {
      throw new DocnetWriteError(`DocNet не прийняв файл листа: ${(err as Error).message}`)
    }

    try {
      await this.#conn.run(
        {
          entity: 'doc_outdoc',
          method: 'insert',
          fieldList: outdocInsertFields,
          execParams: {
            // The fields DocNet's own form sends when it saves a new outgoing document, and no others (its request,
            // read 2026-12-26).
            ID: id,
            caption: typeof caption === 'string' && caption ? caption : 'Вихідний документ',
            version: 1,
            regType: 'AUTO',
            withExecution: false,
            urgent: false,
            controlLevel: 'NONE',
            isDispKind: false,
            isAddRespRow: false,
            isDispTitle: true,
            isDispLinks: true,
            shortTextFontSize: 14,
            docType: 'SIMPLE',
            docKindID: kindId,
            docJournalVolumeID: latest.docJournalVolumeID,
            mi_wfState: 'NEW',
            toDocumentID: draft.appealId,
            linkType: 'toDocument',
            makeExecutorID: post.postId,
            signerID: post.postId,
            makeDepartmentID: department,
            respDepartmentID: department,
            docDeliveryWayID: wayId,
            textCaption: draft.note,
            sheets: String(draft.pages),
            pages: String(draft.pages),
            copies: '1',
            allowManualAttach: 1,
            document,
          },
        },
        signal,
      )
    } catch (err) {
      throw new DocnetWriteError(`DocNet не створив вихідний документ: ${(err as Error).message}`)
    }

    try {
      await this.#conn.run(
        {
          entity: 'doc_addresses',
          method: 'insert',
          fieldList: ['ID'],
          execParams: {
            docID: id,
            correspID: draft.providerId,
            caption: providerName,
            addrText: [providerName, provider.addrText].filter(Boolean).join('\n'),
            sendingType: sentBy,
            isSendAttach: 1,
          },
        },
        signal,
      )
    } catch (err) {
      // A request without its addressee is of no use; the draft goes, so the executor can try again.
      await this.#conn.run({ entity: 'doc_outdoc', method: 'delete', execParams: { ID: id } }, signal).catch(() => {})
      throw new DocnetWriteError(`DocNet не додав адресата до запиту: ${(err as Error).message}`)
    }

    const [made] = await this.#conn
      .repository('doc_outdoc')
      .attrs('draftNumber')
      .where('ID', 'equal', id)
      .select(signal)
    return { draftNumber: typeof made?.draftNumber === 'string' ? made.draftNumber : undefined, sentBy }
  }

  /** Reads the appeal's resolutions, as a draft resolution's plan records them. */
  async resolutionsSnapshot(appealId: number, signal?: AbortSignal): Promise<ExpectedResolutions> {
    return { resolutionIds: sortedIds(await this.#resolutionsOn(appealId, signal)) }
  }

  async createDraft(
    draft: DraftResolution,
    expected: ExpectedResolutions,
    signal?: AbortSignal,
  ): Promise<CreatedResolution> {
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

    const existing = await this.#resolutionsOn(draft.appealId, signal)
    if (JSON.stringify(sortedIds(existing)) !== JSON.stringify(expected.resolutionIds)) {
      throw new DocnetConflictError(
        'У DocNet резолюції до звернення змінилися після того, як проєкт було запропоновано; перегляньте їх і запропонуйте проєкт ще раз',
      )
    }
    const before = new Set(existing.map((r) => r.ID))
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
  async setClassification(c: Classification, expected: Expected, signal?: AbortSignal): Promise<void> {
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
    await this.#updateAppeal(
      {
        ID: c.appealId,
        applTheme: group,
        docThemeID: question.ID,
        docThemeManyID: [question.ID, ...others].join(','),
        ...(c.summary === undefined ? {} : { shortText: c.summary }),
      },
      'класифікацію',
      expected,
      signal,
    )
  }

  /**
   * Links the citizen to the appeal the way DocNet's appeal card does when a citizen is picked: the person's name, sex,
   * category, social status, place of work, region and classification from their card (cdn_person); the address,
   * phone and email from their latest other appeal, or else from their address record; and, while the appeal is not
   * yet registered or reviewed, the repeat mark and previous appeal from DocNet's getPreviousAppealData. A category or
   * social status given by code replaces the one from the person's card. Throws a DocnetWriteError naming what is
   * wrong.
   */
  async setCitizen(
    c: CitizenLink,
    expected: Expected,
    signal?: AbortSignal,
  ): Promise<{ repeatMark?: string; previousAppeal?: string }> {
    const [appeals, people] = await Promise.all([
      this.#conn
        .repository('doc_appldoc')
        .attrs('ID', 'mi_wfState', 'docThemeManyID', 'coverCorrespID', 'mi_modifyDate')
        .where('ID', 'equal', c.appealId)
        .select(signal),
      this.#conn
        .repository('cdn_person')
        .attrs(
          'ID',
          'lastName',
          'firstName',
          'middleName',
          'sexType',
          'socialstatusID',
          'categoryID',
          'workPlacePos',
          'regionID',
          'classID',
        )
        .where('ID', 'equal', c.personId)
        .select(signal),
    ])
    const appeal = appeals[0]
    if (appeal === undefined) throw new DocnetWriteError('Звернення в DocNet не знайдено або немає доступу')
    const person = people[0]
    if (person === undefined) throw new DocnetWriteError('Громадянина в DocNet не знайдено')

    const fields: Row = {
      personID: c.personId,
      lastName: person.lastName,
      firstName: person.firstName,
      middleName: person.middleName,
      sexType: person.sexType,
      socialstatusID: person.socialstatusID,
      categoryID: person.categoryID,
      workPlacePos: person.workPlacePos,
      regionID: person.regionID,
      classID: person.classID,
      ...(await this.#citizenAddress(c.appealId, c.personId, signal)),
    }
    if (c.categoryCode !== undefined) {
      fields.categoryID = await this.#idByCode('cdn_personcategory', c.categoryCode, 'категорії', signal)
    }
    if (c.socialStatusCode !== undefined) {
      fields.socialstatusID = await this.#idByCode(
        'cdn_personsocialstatus',
        c.socialStatusCode,
        'соціального стану',
        signal,
      )
    }

    // DocNet's card fills these only before the appeal is reviewed, and only when the citizen has earlier appeals.
    const repeat: { repeatMark?: string; previousAppeal?: string } = {}
    if (appeal.mi_wfState === 'NEW' || appeal.mi_wfState === 'ONREVIEWING') {
      const questions = String(appeal.docThemeManyID ?? '')
      const answer = await this.#conn.run(
        {
          entity: 'doc_appldoc',
          method: 'getPreviousAppealData',
          execParams: { personID: c.personId, docThemeManyID: questions ? `${questions},-1`.split(',') : undefined },
        },
        signal,
      )
      const previous = (JSON.parse(String(answer.resultData ?? '[]')) as Row[]).filter((p) => p.ID !== c.appealId)
      if (previous.length > 0) {
        const code = repeatCode(appeal.coverCorrespID, previous)
        fields.queryMarkID = await this.#idByCode('doc_querymark', code, 'позначки повторності', signal)
        fields.previousAppealID = previous[0]!.ID
        const marks = await this.#conn
          .repository('doc_querymark')
          .attrs('name')
          .where('code', 'equal', code)
          .select(signal)
        const prev = await this.#conn
          .repository('doc_appldoc')
          .attrs('regNumber')
          .where('ID', 'equal', previous[0]!.ID as number)
          .select(signal)
        repeat.repeatMark = String(marks[0]?.name ?? code)
        repeat.previousAppeal = String(prev[0]?.regNumber ?? previous[0]!.ID)
      }
    }

    await this.#updateAppeal({ ID: c.appealId, ...fields }, 'громадянина', expected, signal)
    return repeat
  }

  /**
   * Registers the appeal the way DocNet's card does: the workflow event «register», which gives it the journal's next
   * number and sends it for consideration (NEW to ONCONSIDERATION). Refuses with a DocnetConflictError if the fields the
   * person reviewed changed since the plan, and with a DocnetWriteError if the appeal is no longer new. Returns the
   * number and state DocNet gave it.
   */
  async register(
    appealId: number,
    expected: Expected,
    signal?: AbortSignal,
  ): Promise<{ regNumber?: string; state: string }> {
    const now = await this.snapshot(appealId, Object.keys(expected), signal)
    const changed = changedAttrs(expected, now)
    if (changed.length > 0) {
      throw new DocnetConflictError(
        `У DocNet звернення змінили після того, як реєстрацію було запропоновано (${changed.join(', ')}); нічого не зареєстровано`,
      )
    }
    if (now.mi_wfState !== 'NEW')
      throw new DocnetWriteError('Звернення вже не нове: його зареєстрували чи змінили стан')
    try {
      await this.#conn.run(
        {
          entity: 'wf_statechart',
          method: 'dispatchSMEvent',
          execParams: { ID: appealId, event: 'register', entity: 'doc_appldoc' },
        },
        signal,
      )
    } catch (err) {
      throw new DocnetWriteError(`DocNet не зареєстрував звернення: ${(err as Error).message}`)
    }
    const after = await this.snapshot(appealId, ['regNumber', 'mi_wfState'], signal)
    return {
      regNumber: typeof after.regNumber === 'string' ? after.regNumber : undefined,
      state: String(after.mi_wfState),
    }
  }

  /**
   * The citizen's address and contacts as DocNet's card takes them: from the person's latest other appeal, or else
   * from their address record (doc_addrdetails) and contacts (cdn_contact).
   */
  async #citizenAddress(appealId: number, personId: number, signal?: AbortSignal): Promise<Row> {
    const latest = await this.#conn
      .repository('doc_appldoc')
      .attrs('ID', ...addressAttrs, 'regionID', 'phoneNumber', 'emailAddress')
      .where('personID', 'equal', personId)
      .where('ID', 'notEqual', appealId)
      .orderByDesc('mi_createDate')
      .limit(1)
      .select(signal)
    if (latest[0] !== undefined) {
      const address = { ...latest[0] }
      delete address.ID
      return address
    }

    const [details, contacts] = await Promise.all([
      this.#conn
        .repository('doc_addrdetails')
        .attrs(...addressAttrs)
        .where('subjectID', 'equal', personId)
        .select(signal),
      this.#conn
        .repository('cdn_contact')
        .attrs('contactTypeID.code', 'value')
        .where('subjectID', 'equal', personId)
        .where('contactTypeID.code', 'in', ['phone', 'email'])
        .orderBy('mi_modifyDate')
        .select(signal),
    ])
    const last = (type: string) => contacts.filter((x) => x['contactTypeID.code'] === type).at(-1)?.value
    return {
      ...(details[0] ?? {}),
      ...(last('phone') === undefined ? {} : { phoneNumber: last('phone') }),
      ...(last('email') === undefined ? {} : { emailAddress: last('email') }),
    }
  }

  /** The ID of the entry with this code in one of DocNet's small lists; a DocnetWriteError names the list if none. */
  async #idByCode(entity: string, code: string, list: string, signal?: AbortSignal): Promise<number> {
    const rows = await this.#conn.repository(entity).attrs('ID').where('code', 'equal', code).select(signal)
    const id = rows[0]?.ID
    if (typeof id !== 'number') throw new DocnetWriteError(`У DocNet немає ${list} з кодом ${code}`)
    return id
  }

  /**
   * Updates the appeal with DocNet's temporary lock held, as DocNet's card does while editing, so that a card open in
   * DocNet makes the update fail rather than be overwritten. Under the lock it reads the fields the plan expected and
   * refuses with a DocnetConflictError if any changed, then sends the modification time it just read, so DocNet's own
   * optimistic check covers the rest. what names the change for the error message.
   */
  async #updateAppeal(execParams: Row, what: string, expected: Expected, signal?: AbortSignal): Promise<void> {
    const appealId = execParams.ID as number
    const lock = { entity: 'doc_appldoc', lockType: 'Temp', ID: appealId }
    try {
      await this.#conn.run({ ...lock, method: 'lock' }, signal)
    } catch (err) {
      throw new DocnetWriteError(
        `DocNet не дав заблокувати звернення для зміни; можливо, його картку зараз редагують: ${(err as Error).message}`,
      )
    }
    try {
      const now = await this.snapshot(appealId, [...Object.keys(expected), 'mi_modifyDate'], signal)
      const changed = changedAttrs(expected, now)
      if (changed.length > 0) {
        throw new DocnetConflictError(
          `У DocNet звернення змінили після того, як зміну було запропоновано (${changed.join(', ')}); нічого не записано`,
        )
      }
      await this.#conn.run(
        {
          entity: 'doc_appldoc',
          method: 'update',
          fieldList: ['ID'],
          execParams: { ...execParams, mi_modifyDate: now.mi_modifyDate },
        },
        signal,
      )
    } catch (err) {
      if (err instanceof DocnetWriteError) throw err
      throw new DocnetWriteError(`DocNet не прийняв ${what}: ${(err as Error).message}`)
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
  /** The department a staff unit belongs to, walking up DocNet's structure. */
  async #departmentOf(staffUnitId: number, signal?: AbortSignal): Promise<number> {
    let unit = staffUnitId
    for (let depth = 0; depth < 6; depth++) {
      const [row] = await this.#conn
        .repository('org_unit')
        .attrs('ID', 'parentID', 'parentID.unitType')
        .where('ID', 'equal', unit)
        .select(signal)
      const parent = row?.parentID
      if (typeof parent !== 'number') break
      if (row!['parentID.unitType'] === 'DEP') return parent
      unit = parent
    }
    throw new DocnetWriteError('У DocNet не знайдено відділу виконавця')
  }

  /** The IDs of the outgoing documents about the appeal, sorted. */
  async #outgoingAbout(appealId: number, signal?: AbortSignal): Promise<number[]> {
    const rows = await this.#conn
      .repository('doc_outdoc')
      .attrs('ID')
      .where('toDocumentID', 'equal', appealId)
      .limit(1000)
      .select(signal)
    return sortedIds(rows)
  }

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

/** The rows' IDs in ascending order, to compare sets of records. */
function sortedIds(rows: Row[]): number[] {
  return rows.map((r) => Number(r.ID)).sort((a, b) => a - b)
}
