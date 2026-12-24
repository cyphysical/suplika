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
  /** The execution deadline (executionTerm) as a day in Kyiv, YYYY-MM-DD, or undefined when there is none. */
  executionTerm: string | undefined
  /** The DocNet ID of the citizen the appeal comes from (personID, a cdn_person), or undefined when there is none. */
  citizenId: number | undefined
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
}

/** DocNet's register of citizens. */
export const citizenEntity = 'cdn_person'

/** The attributes read for a citizen. */
export const citizenAttrs = ['ID', 'lastName', 'firstName', 'middleName', 'fullFIO', 'birthDate'] as const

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

    return rows.map(appealFromRow)
  }

  /**
   * Downloads the main document of the appeal with the given ID. The content is not checked; compare it with
   * Appeal.file using verifyFile. A missing file throws a NotFoundError.
   */
  appealDocument(appealId: number, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    return getDocument(this.#conn, { entity: appealEntity, attribute: appealDocumentAttr, id: appealId }, signal)
  }

  /**
   * Returns up to limit citizens with an ID above afterId, by ID, to walk the whole register a page at a time.
   */
  async listCitizens(q: { afterId: number; limit: number }, signal?: AbortSignal): Promise<Citizen[]> {
    const rows = await this.#conn
      .repository(citizenEntity)
      .attrs(...citizenAttrs)
      .where('ID', 'more', q.afterId)
      .orderBy('ID')
      .limit(q.limit)
      .select(signal)

    return rows.map(citizenFromRow)
  }

  /** Returns the citizens with the given IDs that DocNet has, in no particular order. */
  async citizensByIds(ids: number[], signal?: AbortSignal): Promise<Citizen[]> {
    if (ids.length === 0) {
      return []
    }

    const rows = await this.#conn
      .repository(citizenEntity)
      .attrs(...citizenAttrs)
      .where('ID', 'in', ids)
      .select(signal)

    return rows.map(citizenFromRow)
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
    executionTerm: dayAttr(row, 'executionTerm'),
    citizenId: idAttr(row, 'personID'),
  }
}

function citizenFromRow(row: Row): Citizen {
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
