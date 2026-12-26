import { Conn, getDocument, parseFileMeta, type FileMeta, type Repository, type Row } from './unitybase/index.js'

/** A citizen's written appeal (DocNet entity doc_appldoc), without text fields. The citizen is read separately. */
export interface Appeal {
  id: number
  /** Empty while the appeal is not registered. */
  regNumber: string
  /** Undefined while the appeal is not registered. */
  regDate: Date | undefined
  /** The workflow state (mi_wfState), such as "ONCONSIDERATION". */
  state: string
  modifiedAt: Date
  /** The metadata of the appeal's main document (its scan), or undefined when it has none. */
  file: FileMeta | undefined
  /** The appeal type's name (applTypeID.name), such as «Лист» or «Електронне». */
  appealType: string | undefined
  /**
   * Who executes the appeal: the staff member assigned (respExecutorEOSID), or else the responsible position
   * (respExecutorID), as DocNet captions them.
   */
  executor: string | undefined
  /**
   * The DocNet ID of the person executing the appeal (an org_employee): the fact executor (respExecutorEOSID), or
   * while there is none, the executor responsible in the appeal's resolution. Undefined when neither names a person.
   */
  executorId: number | undefined
  /**
   * Who the appeal is on consideration with, from its main consideration task (doc_considerationtask): the person who
   * considered it, else the person it was sent to, as DocNet captions them; before it is sent, only the post it will go
   * to. Undefined when the appeal has no such task.
   */
  consideredBy?: string
  /** The DocNet ID of that person (an org_employee); undefined while only a post is known. */
  consideredById?: number
  /** The execution deadline (executionTerm) as a day in Kyiv, YYYY-MM-DD, or undefined when there is none. */
  executionTerm: string | undefined
  /** The DocNet ID of the citizen the appeal comes from (personID, a cdn_person), or undefined when there is none. */
  citizenId: number | undefined
  /** The DocNet ID of the appeal's group of questions (applTheme), or undefined when it has none. */
  questionGroupId?: number
  /** The DocNet ID of the appeal's main question (docThemeID), or undefined when it has none. */
  questionId?: number
  /** The DocNet IDs of all the appeal's questions (docThemeManyID), the main one among them. */
  questionIds?: number[]
  /** «Короткий зміст» (shortText); in the department's practice it starts with the chosen subtopic. */
  summary?: string
  /** The citizen's «Категорія» and «Соціальний стан» as the appeal records them, by name. */
  citizenCategory?: string
  citizenSocialStatus?: string
  /** Whether the appeal is a first or a repeated one («Первинне», «Повторне»…), by name (queryMarkID). */
  repeatMark?: string
}

/** A citizen in DocNet's register (entity cdn_person). */
export interface Citizen {
  id: number
  lastName: string
  firstName: string
  middleName: string
  /** The full name as DocNet writes it. */
  fullName: string
  /** YYYY-MM-DD, or undefined when not known. */
  birthDate: string | undefined
  /** DocNet's code (sexType, enum CDN_SEXTYPE): F for a woman, M for a man, ? when not specified. */
  gender: string
  /** The address and contacts; empty fields are undefined. */
  address: CitizenAddress
}

/**
 * A citizen's address and contacts, from the structured address (doc_addrdetails) and the register's contacts
 * (cdn_contact). Each field is undefined when DocNet has none.
 */
export interface CitizenAddress {
  postalCode?: string
  /** The oblast or raion, by DocNet's name for it. */
  region?: string
  /** The town or village. */
  locality?: string
  /** The district as typed in, such as a city district. */
  district?: string
  /** The street with its type, such as «вул. Шевченка». */
  street?: string
  building?: string
  /** The building's block (корпус). */
  housing?: string
  /** The apartment or room, with its type. */
  room?: string
  /** The whole address as one line: DocNet's text when it has one, else put together from the fields. */
  text?: string
  /** Every phone number DocNet has for the citizen, distinct. */
  phones: string[]
  /** Every email address DocNet has for the citizen, distinct. */
  emails: string[]
}

/** A person on the organization's staff who executes appeals (DocNet entity org_employee). */
export interface Executor {
  id: number
  fullName: string
  /** The last name with initials. */
  shortName: string
  /** The DocNet user (uba_user) the person signs in as, for mapping Suplika's users later; undefined when none. */
  userId: number | undefined
  /** The positions the person holds, each with its unit, such as «Головний спеціаліст, Відділ …». */
  positions: string[]
}

/**
 * A resolution on an appeal (doc_resolution): the head's, which assigns the appeal, or an executor's, which passes
 * their part on to others. Every resolution belongs to one appeal.
 */
/**
 * A group of questions (doc_themegroup), the top level of the classifier of citizens' appeals that DocNet asks for when
 * an appeal is registered («Група питань»).
 */
export interface QuestionGroup {
  id: number
  code: string
  name: string
}

/**
 * A question (doc_theme) within a group, the classifier's second level («Питання»). DocNet keeps the question's
 * subtopics, the third level, as text in it, one per line; the chosen subtopic goes into the appeal's «Короткий зміст».
 */
export interface Question {
  id: number
  code: string
  name: string
  /** DocNet's ID of the question's group, if it has one. */
  groupId?: number
  /** The subtopics as DocNet holds them, if any. */
  subtopics?: string
}

/** One of a citizen's appeals in DocNet, as the assistant compares them. */
export interface CitizenAppeal {
  id: number
  regNumber: string | undefined
  regDate: Date | undefined
  state: string
  /** The main question's code and name. */
  question: string | undefined
  summary: string | undefined
  /** The DocNet ID of the person who executed it (the fact executor), and DocNet's caption of them. */
  executorId: number | undefined
  executor: string | undefined
}

/** An entry of one of DocNet's small lists for citizens, such as «Категорія» or «Соціальний стан». */
export interface Option {
  code: string
  name: string
}

/** An organization in DocNet's directory of correspondents, such as a provider the department sends requests to. */
export interface Provider {
  id: number
  /** The short name, as a letter's addressee: «ПрАТ «Київстар»». */
  name: string
  fullName?: string
  /** The code in ЄДРПОУ. */
  edrpou?: string
  address?: string
}

/** DocNet's document kind of the department's requests to providers, «Запит до операторів ЗВГ». */
const providerRequestKind = '02out_zvg'

const providerAttrs = ['ID', 'name', 'fullName', 'OKPOCode', 'addrText']

function providerFrom(row: Row): Provider {
  return {
    id: idAttr(row, 'ID')!,
    name: stringAttr(row, 'name') ?? stringAttr(row, 'fullName') ?? '',
    fullName: stringAttr(row, 'fullName'),
    edrpou: stringAttr(row, 'OKPOCode'),
    address: stringAttr(row, 'addrText'),
  }
}

/** A request to a provider about an appeal: an outgoing document of kind «Запит до операторів ЗВГ». */
export interface OutgoingRequest {
  id: number
  appealId: number
  state: string
  /** The number DocNet gives a draft, «Вих - 002526 / 2026». */
  draftNumber?: string
  regNumber?: string
  regDate?: Date
  createdAt: Date
  /** The addressees, as DocNet writes them. */
  addressee?: string
  /** The short note, «запит П-7». */
  note?: string
  deliveryWay?: string
  hasLetter: boolean
}

export interface Resolution {
  id: number
  /** The appeal's DocNet ID. */
  appealId: number
  /** The executor entry (doc_executor) of the resolution this one delegates from; undefined for a top-level one. */
  parentExecutorId: number | undefined
  /** The workflow state (mi_wfState): NEW for a draft, then SIGNED, then CLOSED. */
  state: string
  text: string | undefined
  /** The deadline as a day in Kyiv, YYYY-MM-DD. */
  executionTerm: string | undefined
  /** Who signs it, as DocNet captions their position. */
  signer: string | undefined
  signedAt: Date | undefined
  madeAt: Date | undefined
  /** The people and units it assigns, from all its items (a simple resolution has one). */
  executors: ResolutionExecutor[]
}

/** Someone a resolution assigns (doc_executor). */
export interface ResolutionExecutor {
  id: number
  /** MAIN, COEXECUTOR, CONTROLLER or INFO (enum DOC_EXECUTORROLE). */
  role: string
  /** Whether they answer for the item. */
  responsible: boolean
  /** The person (org_employee) who performed it, or else who is planned; undefined for a unit without a person. */
  personId: number | undefined
  /** As DocNet captions them. */
  caption: string | undefined
  /** The workflow state, such as ONEXECUTION, EXECUTED or DELEGATED. */
  state: string | undefined
  executedAt: Date | undefined
}

/** DocNet's register of citizens. */
export const citizenEntity = 'cdn_person'

/** The attributes read for a citizen. */
export const citizenAttrs = ['ID', 'lastName', 'firstName', 'middleName', 'fullFIO', 'birthDate', 'sexType'] as const

/** Applies the account's access rights; the base registry doc_document does not, so it is never read. */
export const appealEntity = 'doc_appldoc'

/** The file attribute holding an appeal's main document. */
const appealDocumentAttr = 'document'

/** The attributes every appeal listing selects: no text fields, and the citizen only by reference. */
export const appealAttrs = [
  'ID',
  'regNumber',
  'regDate',
  'mi_wfState',
  'mi_modifyDate',
  appealDocumentAttr,
  'applTypeID.name',
  'respExecutorEOSID.caption',
  'respExecutorID.caption',
  'executionTerm',
  'personID',
  'respExecutorEOSID.employeeID',
  'applTheme',
  'docThemeID',
  'docThemeManyID',
  'categoryID.name',
  'socialstatusID.name',
  'queryMarkID.name',
  // A short text field, unlike the appeal's others: «Короткий зміст», a line or two.
  'shortText',
] as const

/**
 * Selects which appeals listAppeals returns. limit and order are required; the filters are ANDed, and an omitted
 * filter selects all appeals.
 *
 * To walk all appeals from a saved position (time T, ID N) even when many share a modification time, list
 * modifiedAt T with afterId N until a page comes back short, then modifiedAfter T. DocNet keeps modification times to
 * the second.
 */
export interface AppealQuery {
  /** The most appeals to return, at least 1. */
  limit: number
  /** By modification time, then ID: newest first, or oldest first to walk appeals from a saved position. */
  order: 'newestFirst' | 'oldestFirst'
  /** Selects appeals modified at exactly this time. Cannot be combined with modifiedAfter. */
  modifiedAt?: Date
  /** Selects appeals modified after this time. */
  modifiedAfter?: Date
  /** Selects appeals with an ID above this one. */
  afterId?: number
  /**
   * Selects the appeals whose fact executor is this person (DocNet's org_employee ID), in any of their positions. It
   * misses appeals only their resolution assigns to the person; to find those, filter on Appeal.executorId.
   */
  executorId?: number
}

/** Everything a client needs. All fields are required. */
export interface DocnetConfig {
  /** The server's root URL, for example "https://docnet.example:8443". */
  baseUrl: string
  /** The login sent in the UBIP authorization header. DocNet accepts it only from whitelisted IP addresses. */
  user: string
  /** Sends every request. TLS, timeouts and proxies are configured on it. */
  fetch: typeof fetch
}

/** Reads appeals from Megapolis.DocNet. It holds no session. */
export class DocnetClient {
  readonly #conn: Conn
  readonly #enums = new Map<string, Promise<Map<string, string>>>()

  /** Throws an error naming the first missing setting. */
  constructor(config: DocnetConfig) {
    this.#conn = new Conn(config)
  }

  /**
   * Returns the appeals the account can see that match q, in q.order. A request the account has no rights for
   * throws an AccessDeniedError.
   */
  async listAppeals(q: AppealQuery, signal?: AbortSignal): Promise<Appeal[]> {
    const repo = queryRepository(q, this.#conn.repository(appealEntity)).attrs(...appealAttrs)
    const rows = await repo.select(signal)

    return this.#withConsideration(await this.#withResolutionExecutors(rows.map(appealFromRow), signal), signal)
  }

  /** Returns the appeals with these IDs that the account can see, in no particular order. */
  async appealsByIds(ids: number[], signal?: AbortSignal): Promise<Appeal[]> {
    const rows: Row[] = []
    for (let i = 0; i < ids.length; i += inBatch) {
      rows.push(
        ...(await this.#conn
          .repository(appealEntity)
          .attrs(...appealAttrs)
          .where('ID', 'in', ids.slice(i, i + inBatch))
          .select(signal)),
      )
    }

    return this.#withConsideration(await this.#withResolutionExecutors(rows.map(appealFromRow), signal), signal)
  }

  /** Returns every resolution on the appeals with these IDs, each with the executors of its items. */
  /** The requests to providers about these appeals, oldest first. */
  async requestsOf(appealIds: number[], signal?: AbortSignal): Promise<OutgoingRequest[]> {
    const rows: Row[] = []
    for (let i = 0; i < appealIds.length; i += inBatch) {
      rows.push(
        ...(await this.#conn
          .repository('doc_outdoc')
          .attrs(
            'ID',
            'toDocumentID',
            'mi_wfState',
            'draftNumber',
            'regNumber',
            'regDate',
            'mi_createDate',
            'addressees',
            'textCaption',
            'docDeliveryWayID.name',
            'document',
          )
          .where('toDocumentID', 'in', appealIds.slice(i, i + inBatch))
          .where('docKindID.code', 'equal', providerRequestKind)
          .orderBy('ID')
          .select(signal)),
      )
    }
    return rows.map((r) => ({
      id: idAttr(r, 'ID')!,
      appealId: idAttr(r, 'toDocumentID')!,
      state: stringAttr(r, 'mi_wfState') ?? '',
      draftNumber: stringAttr(r, 'draftNumber'),
      regNumber: stringAttr(r, 'regNumber'),
      regDate: timeAttr(r, 'regDate'),
      createdAt: timeAttr(r, 'mi_createDate') ?? new Date(0),
      addressee: stringAttr(r, 'addressees'),
      note: stringAttr(r, 'textCaption'),
      deliveryWay: stringAttr(r, 'docDeliveryWayID.name'),
      hasLetter: parseFileMeta(r.document) !== undefined,
    }))
  }

  /** The letter of a request to a provider, as DocNet stores it (PDF). */
  requestLetter(requestId: number, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    return getDocument(this.#conn, { entity: 'doc_outdoc', attribute: 'document', id: requestId }, signal)
  }

  async resolutionsOf(appealIds: number[], signal?: AbortSignal): Promise<Resolution[]> {
    const select = async (entity: string, attrs: readonly string[], attr: string, ids: number[]) => {
      const rows: Row[] = []
      for (let i = 0; i < ids.length; i += inBatch) {
        rows.push(
          ...(await this.#conn
            .repository(entity)
            .attrs(...attrs)
            .where(attr, 'in', ids.slice(i, i + inBatch))
            .orderBy('ID')
            .select(signal)),
        )
      }
      return rows
    }

    const resolutions = await select('doc_resolution', resolutionAttrs, 'docID', appealIds)
    const items = await select(
      'doc_resolutionitem',
      ['ID', 'resolutionID'],
      'resolutionID',
      resolutions.map((r) => idAttr(r, 'ID')!),
    )
    const resolutionOfItem = new Map(items.map((i) => [idAttr(i, 'ID')!, idAttr(i, 'resolutionID')!]))
    const executors = await select('doc_executor', resolutionExecutorAttrs, 'execItemID', [...resolutionOfItem.keys()])

    const byResolution = new Map<number, ResolutionExecutor[]>()
    for (const x of executors) {
      const resolution = resolutionOfItem.get(idAttr(x, 'execItemID')!)
      if (resolution === undefined) continue
      const performed = idAttr(x, 'orgUnitEOSID.employeeID')
      const list = byResolution.get(resolution) ?? []
      list.push({
        id: idAttr(x, 'ID')!,
        role: stringAttr(x, 'execRole') ?? '',
        responsible: value(x, 'respForExecItem') === true || value(x, 'respForExecItem') === 1,
        personId: performed ?? idAttr(x, 'plannedOrgUnitEOSID.employeeID'),
        caption:
          (performed !== undefined
            ? stringAttr(x, 'orgUnitEOSID.caption')
            : (stringAttr(x, 'plannedOrgUnitCaption') ?? stringAttr(x, 'plannedOrgUnitEOSID.caption'))) ??
          stringAttr(x, 'orgUnitID.caption'),
        state: stringAttr(x, 'mi_wfState'),
        executedAt: timeAttr(x, 'executionDate'),
      })
      byResolution.set(resolution, list)
    }

    return resolutions.map((r) => {
      const id = idAttr(r, 'ID')!
      return {
        id,
        appealId: idAttr(r, 'docID')!,
        parentExecutorId: idAttr(r, 'parentExecutorID'),
        state: stringAttr(r, 'mi_wfState') ?? '',
        text: text(stringAttr(r, 'shortText')),
        executionTerm: dayAttr(r, 'executionTerm'),
        signer: stringAttr(r, 'signerID.caption'),
        signedAt: timeAttr(r, 'signDate'),
        madeAt: timeAttr(r, 'makeDate'),
        executors: byResolution.get(id) ?? [],
      }
    })
  }

  /**
   * Fills in the executor of appeals that have no fact executor (respExecutorEOSID) yet from their resolution: the
   * executor responsible for an item (doc_executor.respForExecItem), else the first «Головний» (some signed resolutions
   * mark nobody responsible), the one who performed it or else the one planned; never from a draft.
   * DocNet sets the fact executor only later; until then the resolution names the person the appeal is assigned to.
   * On 2026-12-24, among the latest 1,000 appeals, this named a person for 190 of 203 that named only a position, and
   * agreed with the fact executor in 780 of 786 that had one.
   */
  async #withResolutionExecutors(appeals: Appeal[], signal?: AbortSignal): Promise<Appeal[]> {
    const open = appeals.filter((a) => a.executorId === undefined).map((a) => a.id)
    if (open.length === 0) {
      return appeals
    }

    // DocNet fails on long lists in one condition: a hundred at a time.
    const items: Row[] = []
    for (let i = 0; i < open.length; i += inBatch) {
      items.push(
        ...(await this.#conn
          .repository('doc_execitem')
          .attrs('ID', 'docID')
          .where('docID', 'in', open.slice(i, i + inBatch))
          .select(signal)),
      )
    }
    const docOfItem = new Map(items.map((i) => [idAttr(i, 'ID')!, idAttr(i, 'docID')!]))
    const itemIds = [...docOfItem.keys()]
    const executors: Row[] = []
    for (let i = 0; i < itemIds.length; i += inBatch) {
      executors.push(
        ...(await this.#conn
          .repository('doc_executor')
          .attrs(...resolutionExecutorAttrs)
          .where('execItemID', 'in', itemIds.slice(i, i + inBatch))
          .orderBy('ID')
          .select(signal)),
      )
    }

    // The executor answering for the item; where nobody is marked so, the first «Головний». Drafts (NEW) do not count.
    const responsible = new Map<number, { id: number; caption: string | undefined; rank: number }>()
    for (const x of executors) {
      if (value(x, 'mi_wfState') === 'NEW') continue
      const rank =
        value(x, 'respForExecItem') === true || value(x, 'respForExecItem') === 1
          ? 0
          : value(x, 'execRole') === 'MAIN'
            ? 1
            : undefined
      if (rank === undefined) continue
      const performed = idAttr(x, 'orgUnitEOSID.employeeID')
      const id = performed ?? idAttr(x, 'plannedOrgUnitEOSID.employeeID')
      const doc = docOfItem.get(idAttr(x, 'execItemID')!)
      if (id === undefined || doc === undefined || (responsible.get(doc)?.rank ?? 2) <= rank) continue
      const caption =
        performed !== undefined
          ? stringAttr(x, 'orgUnitEOSID.caption')
          : (stringAttr(x, 'plannedOrgUnitCaption') ?? stringAttr(x, 'plannedOrgUnitEOSID.caption'))
      responsible.set(doc, { id, caption, rank })
    }

    return appeals.map((a) => {
      const r = a.executorId === undefined ? responsible.get(a.id) : undefined
      return r === undefined ? a : { ...a, executorId: r.id, executor: r.caption ?? a.executor }
    })
  }

  /**
   * Fills in who each appeal is on consideration with, from its main consideration task. The task names the person
   * who considered it once a resolution is signed (orgUnitEOSID), the person it was sent to while it is on
   * consideration (plannedOrgUnitEOSID), and before that only a post (orgUnitID); on the test server each open appeal
   * had exactly one main task (2026-12-26).
   */
  async #withConsideration(appeals: Appeal[], signal?: AbortSignal): Promise<Appeal[]> {
    const ids = appeals.map((a) => a.id)
    const tasks: Row[] = []
    for (let i = 0; i < ids.length; i += inBatch) {
      tasks.push(
        ...(await this.#conn
          .repository('doc_considerationtask')
          .attrs(
            'docID',
            'orgUnitID.caption',
            'orgUnitEOSID.employeeID',
            'orgUnitEOSID.caption',
            'plannedOrgUnitEOSID.employeeID',
            'plannedOrgUnitEOSID.caption',
            'plannedOrgUnitCaption',
          )
          .where('docID', 'in', ids.slice(i, i + inBatch))
          .where('isMainTask', 'equal', true)
          .orderBy('ID')
          .select(signal)),
      )
    }

    const byAppeal = new Map<number, Pick<Appeal, 'consideredBy' | 'consideredById'>>()
    for (const t of tasks) {
      const appeal = idAttr(t, 'docID')
      if (appeal === undefined || byAppeal.has(appeal)) continue
      const performed = idAttr(t, 'orgUnitEOSID.employeeID')
      const planned = idAttr(t, 'plannedOrgUnitEOSID.employeeID')
      byAppeal.set(
        appeal,
        performed !== undefined
          ? { consideredById: performed, consideredBy: stringAttr(t, 'orgUnitEOSID.caption') }
          : planned !== undefined
            ? {
                consideredById: planned,
                consideredBy: stringAttr(t, 'plannedOrgUnitCaption') ?? stringAttr(t, 'plannedOrgUnitEOSID.caption'),
              }
            : { consideredBy: stringAttr(t, 'orgUnitID.caption') },
      )
    }

    return appeals.map((a) => ({ ...a, ...byAppeal.get(a.id) }))
  }

  /**
   * Downloads the main document of the appeal with the given ID. The content is not checked; compare it with
   * Appeal.file using verifyFile. A missing file throws a NotFoundError.
   */
  appealDocument(appealId: number, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    return getDocument(this.#conn, { entity: appealEntity, attribute: appealDocumentAttr, id: appealId }, signal)
  }

  /**
   * Returns up to limit citizens whose full name contains name, ignoring case, by full name, and only those of the
   * given gender code when q.gender is set, each with their address and contacts. DocNet's register has no useful
   * change history (few records are ever modified), so a name search is the way to find citizens.
   */
  async searchCitizens(q: { name: string; gender?: string; limit: number }, signal?: AbortSignal): Promise<Citizen[]> {
    let repo = this.#conn
      .repository(citizenEntity)
      .attrs(...citizenAttrs)
      .where('fullFIO', 'like', `%${q.name}%`)
    if (q.gender !== undefined) {
      repo = repo.where('sexType', 'equal', q.gender)
    }

    const rows = await repo.orderBy('fullFIO').limit(q.limit).select(signal)
    return this.#withAddresses(rows, signal)
  }

  /** Returns the citizens with the given IDs that DocNet has, in no particular order, with addresses and contacts. */
  async citizensByIds(ids: number[], signal?: AbortSignal): Promise<Citizen[]> {
    if (ids.length === 0) {
      return []
    }

    const rows = await this.#conn
      .repository(citizenEntity)
      .attrs(...citizenAttrs)
      .where('ID', 'in', ids)
      .select(signal)

    return this.#withAddresses(rows, signal)
  }

  /** Returns every staff member who holds a position (has an assignment, org_employeeonstaff), with their positions. */
  /**
   * Returns the citizen's appeals that the account may see, newest registered first, at most limit. Appeals not yet
   * registered come last.
   */
  async citizenAppeals(personId: number, limit: number, signal?: AbortSignal): Promise<CitizenAppeal[]> {
    const rows = await this.#conn
      .repository(appealEntity)
      .attrs(
        'ID',
        'regNumber',
        'regDate',
        'mi_wfState',
        'docThemeID.code',
        'docThemeID.name',
        'shortText',
        'respExecutorEOSID.employeeID',
        'respExecutorEOSID.caption',
      )
      .where('personID', 'equal', personId)
      .orderByDesc('regDate')
      .limit(limit)
      .select(signal)

    return rows.map((r) => ({
      id: idAttr(r, 'ID')!,
      regNumber: stringAttr(r, 'regNumber'),
      regDate: timeAttr(r, 'regDate'),
      state: stringAttr(r, 'mi_wfState') ?? '',
      question:
        [stringAttr(r, 'docThemeID.code'), stringAttr(r, 'docThemeID.name')].filter(Boolean).join(' ') || undefined,
      summary: text(stringAttr(r, 'shortText')),
      executorId: idAttr(r, 'respExecutorEOSID.employeeID'),
      executor: stringAttr(r, 'respExecutorEOSID.caption'),
    }))
  }

  /** Counts each citizen's appeals the account may see, by the citizen's DocNet ID. */
  async appealCounts(personIds: number[], signal?: AbortSignal): Promise<Map<number, number>> {
    const counts = new Map<number, number>()
    for (let i = 0; i < personIds.length; i += inBatch) {
      const rows = await this.#conn
        .repository(appealEntity)
        .attrs('ID', 'personID')
        .where('personID', 'in', personIds.slice(i, i + inBatch))
        .limit(10_000)
        .select(signal)
      for (const r of rows) {
        const id = idAttr(r, 'personID')!
        counts.set(id, (counts.get(id) ?? 0) + 1)
      }
    }
    return counts
  }

  /** Reads DocNet's lists «Категорія» (cdn_personcategory) and «Соціальний стан» (cdn_personsocialstatus). */
  /**
   * Every organization the department has sent a request to, with how many requests: the providers it deals with
   * (about 200, 2026-12-26). One read of all requests' addressees.
   */
  async listProviders(signal?: AbortSignal): Promise<{ provider: Provider; requests: number }[]> {
    const [kind] = await this.#conn
      .repository('doc_kind')
      .attrs('ID')
      .where('code', 'equal', providerRequestKind)
      .select(signal)
    if (kind === undefined) throw new Error(`docnet: no document kind ${providerRequestKind}`)
    const addressees = await this.#conn
      .repository('doc_addresses')
      .attrs('correspID')
      .where('docID.docKindID', 'equal', idAttr(kind, 'ID')!)
      .limit(1_000_000)
      .select(signal)
    const counts = new Map<number, number>()
    for (const a of addressees) {
      const id = idAttr(a, 'correspID')
      if (id !== undefined) counts.set(id, (counts.get(id) ?? 0) + 1)
    }

    const ids = [...counts.keys()]
    const providers: { provider: Provider; requests: number }[] = []
    for (let i = 0; i < ids.length; i += 500) {
      const rows = await this.#conn
        .repository('cdn_organization')
        .attrs(...providerAttrs)
        .where('ID', 'in', ids.slice(i, i + 500))
        .select(signal)
      for (const row of rows) {
        const provider = providerFrom(row)
        providers.push({ provider, requests: counts.get(provider.id) ?? 0 })
      }
    }
    return providers
  }

  /** Organizations in DocNet's directory whose name contains text, or whose ЄДРПОУ code is text; at most limit. */
  async searchProviders(text: string, limit: number, signal?: AbortSignal): Promise<Provider[]> {
    const q = this.#conn.repository('cdn_organization').attrs(...providerAttrs)
    const rows = /^\d{6,10}$/.test(text)
      ? await q.where('OKPOCode', 'equal', text).limit(limit).select(signal)
      : await q.where('name', 'like', text).limit(limit).select(signal)
    return rows.map(providerFrom)
  }

  async citizenOptions(signal?: AbortSignal): Promise<{ categories: Option[]; socialStatuses: Option[] }> {
    const read = async (entity: string) =>
      (await this.#conn.repository(entity).attrs('code', 'name').limit(1000).select(signal)).map((r) => ({
        code: stringAttr(r, 'code') ?? '',
        name: stringAttr(r, 'name') ?? '',
      }))
    const [categories, socialStatuses] = await Promise.all([read('cdn_personcategory'), read('cdn_personsocialstatus')])
    return { categories, socialStatuses }
  }

  /** Reads the classifier of appeals' questions: all its groups, and the questions DocNet offers for appeals. */
  async listQuestions(signal?: AbortSignal): Promise<{ groups: QuestionGroup[]; questions: Question[] }> {
    const [groups, questions] = await Promise.all([
      this.#conn.repository('doc_themegroup').attrs('ID', 'code', 'name').limit(10_000).select(signal),
      this.#conn
        .repository('doc_theme')
        .attrs('ID', 'code', 'name', 'themeGroupID', 'shortText')
        // A question names the document types it applies to; appeals' questions name doc_appldoc.
        .where('entity', 'like', 'doc_appldoc')
        .limit(10_000)
        .select(signal),
    ])

    return {
      groups: groups.map((g) => ({
        id: idAttr(g, 'ID')!,
        code: stringAttr(g, 'code') ?? '',
        name: stringAttr(g, 'name') ?? '',
      })),
      questions: questions.map((q) => ({
        id: idAttr(q, 'ID')!,
        code: stringAttr(q, 'code') ?? '',
        name: stringAttr(q, 'name') ?? '',
        groupId: idAttr(q, 'themeGroupID'),
        subtopics: stringAttr(q, 'shortText'),
      })),
    }
  }

  async listExecutors(signal?: AbortSignal): Promise<Executor[]> {
    const assigned = await this.#conn
      .repository('org_employeeonstaff')
      .attrs('employeeID')
      .limit(100_000)
      .select(signal)
    const ids = [...new Set(assigned.map((a) => idAttr(a, 'employeeID')).filter((id) => id !== undefined))]

    const executors: Executor[] = []
    for (let i = 0; i < ids.length; i += 500) {
      executors.push(...(await this.executorsByIds(ids.slice(i, i + 500), signal)))
    }

    return executors.sort((a, b) => a.fullName.localeCompare(b.fullName, 'uk'))
  }

  /** Returns the staff members with the given IDs that DocNet has, with their positions, in no particular order. */
  async executorsByIds(ids: number[], signal?: AbortSignal): Promise<Executor[]> {
    if (ids.length === 0) {
      return []
    }

    const [people, assignments] = await Promise.all([
      this.#conn
        .repository('org_employee')
        .attrs('ID', 'fullFIO', 'shortFIO', 'userID')
        .where('ID', 'in', ids)
        .select(signal),
      this.#conn
        .repository('org_employeeonstaff')
        .attrs('employeeID', 'staffUnitID.name', 'staffUnitID.parentID.caption')
        .where('employeeID', 'in', ids)
        .orderBy('ID')
        .select(signal),
    ])

    const positionsOf = new Map<number, string[]>()
    for (const a of assignments) {
      const id = idAttr(a, 'employeeID')!
      const position = [stringAttr(a, 'staffUnitID.name'), stringAttr(a, 'staffUnitID.parentID.caption')]
        .filter(Boolean)
        .join(', ')
      if (position) positionsOf.set(id, [...new Set([...(positionsOf.get(id) ?? []), position])])
    }

    return people.map((p) => {
      const id = idAttr(p, 'ID')!
      return {
        id,
        fullName: stringAttr(p, 'fullFIO') ?? '',
        shortName: stringAttr(p, 'shortFIO') ?? '',
        userId: idAttr(p, 'userID'),
        positions: positionsOf.get(id) ?? [],
      }
    })
  }

  /** Reads the addresses and contacts of the citizens in rows, in two requests, and returns the citizens. */
  async #withAddresses(rows: Row[], signal?: AbortSignal): Promise<Citizen[]> {
    const ids = rows.map((r) => idAttr(r, 'ID')).filter((id) => id !== undefined)
    if (ids.length === 0) {
      return []
    }

    const [details, contacts, streetTypes, roomTypes] = await Promise.all([
      this.#conn
        .repository('doc_addrdetails')
        .attrs(...addressAttrs)
        .where('subjectID', 'in', ids)
        .orderBy('ID')
        .select(signal),
      this.#conn
        .repository('cdn_contact')
        .attrs('subjectID', 'contactTypeID.code', 'value')
        .where('subjectID', 'in', ids)
        .orderBy('ID')
        .select(signal),
      this.#enumNames('DOC_TYPESTREET', signal),
      this.#enumNames('DOC_TYPEROOM', signal),
    ])

    // A few citizens have more than one structured address: the latest, by ID, wins.
    const detailsOf = new Map<number, Row>()
    for (const d of details) detailsOf.set(idAttr(d, 'subjectID')!, d)
    const contactsOf = new Map<number, Row[]>()
    for (const c of contacts) {
      const id = idAttr(c, 'subjectID')!
      contactsOf.set(id, [...(contactsOf.get(id) ?? []), c])
    }

    return rows.map((row) => {
      const id = idAttr(row, 'ID')!
      return {
        ...citizenFromRow(row),
        address: citizenAddress(detailsOf.get(id), contactsOf.get(id) ?? [], streetTypes, roomTypes),
      }
    })
  }

  /** The names of an enum group's codes, read once and kept. */
  #enumNames(group: string, signal?: AbortSignal): Promise<Map<string, string>> {
    let names = this.#enums.get(group)
    if (names === undefined) {
      names = this.#conn
        .repository('ubm_enum')
        .attrs('code', 'name')
        .where('eGroup', 'equal', group)
        .select(signal)
        .then((rows) => new Map(rows.map((r) => [String(r.code), String(r.name)])))
      // A failed read is not kept, so the next import tries again.
      names.catch(() => this.#enums.delete(group))
      this.#enums.set(group, names)
    }

    return names
  }

  /** Returns the request listAppeals would send for q, without sending it. */
  appealsUbql(q: AppealQuery): string {
    return queryRepository(q, this.#conn.repository(appealEntity))
      .attrs(...appealAttrs)
      .toUbql()
  }
}

/** Adds q's conditions, order and limit to r, or throws an error naming the invalid field. */
function queryRepository(q: AppealQuery, r: Repository): Repository {
  if (!Number.isInteger(q.limit) || q.limit < 1) {
    throw new Error(`docnet: query: limit must be at least 1, got ${q.limit}`)
  }

  if (q.modifiedAt !== undefined && q.modifiedAfter !== undefined) {
    throw new Error('docnet: query: modifiedAt and modifiedAfter cannot both be set')
  }

  if (q.modifiedAt !== undefined) {
    r = r.where('mi_modifyDate', 'equal', q.modifiedAt)
  }

  if (q.modifiedAfter !== undefined) {
    r = r.where('mi_modifyDate', 'more', q.modifiedAfter)
  }

  if (q.afterId !== undefined && q.afterId !== 0) {
    r = r.where('ID', 'more', q.afterId)
  }

  if (q.executorId !== undefined) {
    r = r.where('respExecutorEOSID.employeeID', 'equal', q.executorId)
  }

  switch (q.order) {
    case 'newestFirst':
      r = r.orderByDesc('mi_modifyDate').orderByDesc('ID')
      break
    case 'oldestFirst':
      r = r.orderBy('mi_modifyDate').orderBy('ID')
      break
    default:
      throw new Error(`docnet: query: order must be newestFirst or oldestFirst, got ${String(q.order)}`)
  }

  return r.limit(q.limit)
}

/** How many IDs one `in` condition carries: DocNet answers HTTP 500 to a few hundred. */
const inBatch = 100

/** A resolution's attributes. */
const resolutionAttrs = [
  'ID',
  'docID',
  'parentExecutorID',
  'mi_wfState',
  'shortText',
  'executionTerm',
  'signerID.caption',
  'signDate',
  'makeDate',
] as const

/** A resolution executor's attributes. */
const resolutionExecutorAttrs = [
  'ID',
  'execItemID',
  'execRole',
  'mi_wfState',
  'executionDate',
  'orgUnitID.caption',
  'respForExecItem',
  'orgUnitEOSID.employeeID',
  'orgUnitEOSID.caption',
  'plannedOrgUnitEOSID.employeeID',
  'plannedOrgUnitEOSID.caption',
  'plannedOrgUnitCaption',
] as const

function appealFromRow(row: Row): Appeal {
  const id = value(row, 'ID')
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) {
    throw new Error(`docnet: ID: want an integer, got ${JSON.stringify(id)}`)
  }

  const state = stringAttr(row, 'mi_wfState')
  if (state === undefined) {
    throw new Error(`docnet: appeal ${id}: mi_wfState is null`)
  }

  const modifiedAt = timeAttr(row, 'mi_modifyDate')
  if (modifiedAt === undefined) {
    throw new Error(`docnet: appeal ${id}: mi_modifyDate is null`)
  }

  let file: FileMeta | undefined
  try {
    file = parseFileMeta(value(row, appealDocumentAttr))
  } catch (err) {
    throw new Error(`docnet: appeal ${id}: ${(err as Error).message}`, { cause: err })
  }

  return {
    id,
    regNumber: stringAttr(row, 'regNumber') ?? '',
    regDate: timeAttr(row, 'regDate'),
    state,
    modifiedAt,
    file,
    appealType: stringAttr(row, 'applTypeID.name'),
    executor: stringAttr(row, 'respExecutorEOSID.caption') ?? stringAttr(row, 'respExecutorID.caption'),
    executorId: idAttr(row, 'respExecutorEOSID.employeeID'),
    executionTerm: dayAttr(row, 'executionTerm'),
    citizenId: idAttr(row, 'personID'),
    questionGroupId: idAttr(row, 'applTheme'),
    questionId: idAttr(row, 'docThemeID'),
    // DocNet gives a list attribute as IDs separated by commas.
    questionIds: (stringAttr(row, 'docThemeManyID') ?? '')
      .split(',')
      .map(Number)
      .filter((n) => Number.isSafeInteger(n) && n > 0),
    summary: text(stringAttr(row, 'shortText')),
    citizenCategory: stringAttr(row, 'categoryID.name'),
    citizenSocialStatus: stringAttr(row, 'socialstatusID.name'),
    repeatMark: stringAttr(row, 'queryMarkID.name'),
  }
}

/** The structured address's attributes. */
const addressAttrs = [
  'ID',
  'subjectID',
  'indexNumber',
  'regionID.name',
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
] as const

/** Contact types (cdn_contacttype codes) that hold a phone number, an email address or an address as text. */
const phoneTypes = new Set(['phone', 'mobPhone', 'mobileID'])
const emailTypes = new Set(['email', 'web-email'])
const addressTypes = ['actualAddr', 'legalAddr', 'location']

function citizenAddress(
  d: Row | undefined,
  contacts: Row[],
  streetTypes: Map<string, string>,
  roomTypes: Map<string, string>,
): CitizenAddress {
  const s = (attr: string) => (d === undefined ? undefined : text(stringAttr(d, attr)))
  const typed = (type: string | undefined, names: Map<string, string>, value: string | undefined) =>
    value === undefined
      ? undefined
      : [type === undefined ? undefined : (names.get(type) ?? type), value].filter(Boolean).join(' ')
  const contact = (types: Set<string>) =>
    contacts.filter((c) => types.has(String(value(c, 'contactTypeID.code')))).map((c) => text(stringAttr(c, 'value')))

  const a: CitizenAddress = {
    postalCode: s('indexNumber'),
    region: s('regionID.name'),
    locality: s('localityAddress'),
    district: s('district'),
    street: typed(s('streetType'), streetTypes, s('streetName')),
    building: s('numBuilding'),
    housing: s('numHousing'),
    room: typed(s('roomType'), roomTypes, s('roomNumber')),
    phones: distinct([s('phoneNumber'), ...contact(phoneTypes)]),
    emails: distinct([s('emailAddress'), ...contact(emailTypes)]),
  }

  // DocNet's own one-line address, by preference of type; else the fields joined.
  const byType = addressTypes
    .map((t) => contacts.find((c) => value(c, 'contactTypeID.code') === t))
    .find((c) => c !== undefined)
  const own = byType === undefined ? undefined : text(stringAttr(byType, 'value'))
  const joined = [a.postalCode, a.region, a.locality, a.district, a.street, a.building, a.housing, a.room]
    .filter(Boolean)
    .join(', ')
  a.text = own ?? (joined === '' ? undefined : joined)

  return a
}

/** The trimmed string, or undefined when it is empty. */
function text(s: string | undefined): string | undefined {
  const t = s?.trim()
  return t === '' ? undefined : t
}

function distinct(values: (string | undefined)[]): string[] {
  return [...new Set(values.filter((v) => v !== undefined))]
}

function citizenFromRow(row: Row): Omit<Citizen, 'address'> {
  const id = idAttr(row, 'ID')
  if (id === undefined) {
    throw new Error('docnet: citizen without an ID')
  }

  return {
    id,
    lastName: stringAttr(row, 'lastName') ?? '',
    firstName: stringAttr(row, 'firstName') ?? '',
    middleName: stringAttr(row, 'middleName') ?? '',
    fullName: stringAttr(row, 'fullFIO') ?? '',
    birthDate: dayAttr(row, 'birthDate'),
    gender: stringAttr(row, 'sexType') ?? '?',
  }
}

/** Returns an ID attribute, or undefined when it is null. */
function idAttr(row: Row, attr: string): number | undefined {
  const v = value(row, attr)
  if (v === null) {
    return undefined
  }

  if (typeof v !== 'number' || !Number.isSafeInteger(v)) {
    throw new Error(`docnet: ${attr}: want an integer, got ${JSON.stringify(v)}`)
  }

  return v
}

const kyivDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' })

/**
 * Returns the day of a date attribute as YYYY-MM-DD in Kyiv, or undefined when it is null. DocNet sends a date as
 * YYYY-MM-DD or as the time of its midnight.
 */
function dayAttr(row: Row, attr: string): string | undefined {
  const s = stringAttr(row, attr)
  if (s === undefined || /^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s
  }

  const d = new Date(s)
  if (Number.isNaN(d.getTime())) {
    throw new Error(`docnet: ${attr}: not a date: ${s}`)
  }

  return kyivDay.format(d)
}

/** Returns the row's value for attr, or throws when the column is missing. */
function value(row: Row, attr: string): unknown {
  if (!(attr in row)) {
    throw new Error(`docnet: column ${attr} missing from the response`)
  }

  return row[attr]
}

/** Returns the string value of attr, or undefined when it is null. */
function stringAttr(row: Row, attr: string): string | undefined {
  const v = value(row, attr)
  if (v === null) {
    return undefined
  }

  if (typeof v !== 'string') {
    throw new Error(`docnet: ${attr}: want a string, got ${typeof v}`)
  }

  return v
}

/** Parses attr as an RFC 3339 time, or returns undefined when it is null. */
function timeAttr(row: Row, attr: string): Date | undefined {
  const s = stringAttr(row, attr)
  if (s === undefined) {
    return undefined
  }

  const d = new Date(s)
  if (Number.isNaN(d.getTime()) || !/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    throw new Error(`docnet: ${attr}: not an RFC 3339 time: ${s}`)
  }

  return d
}
