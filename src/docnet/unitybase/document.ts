import { createHash } from 'node:crypto'
import type { Conn } from './conn.js'
import { errorFromResponse, IntegrityError } from './errors.js'

/** The metadata UnityBase keeps in a file attribute, such as doc_appldoc.document. */
export interface FileMeta {
  /** The file's original name. It can contain personal data, such as a citizen's surname. */
  origName: string
  contentType: string
  size: number
  /** The hex MD5 of the content. */
  md5: string
  revision: number
  store: string
  relPath: string
  fName: string
  v: number
}

/**
 * Decodes a file attribute's value as returned by a select: a JSON string, or null when the record has no file.
 * Returns undefined for null and for an empty string.
 */
export function parseFileMeta(value: unknown): FileMeta | undefined {
  if (value === null || value === undefined || value === '') {
    return undefined
  }

  if (typeof value !== 'string') {
    throw new Error(`unitybase: file metadata: want a JSON string, got ${typeof value}`)
  }

  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(value) as Record<string, unknown>
  } catch (err) {
    throw new Error(`unitybase: file metadata: ${(err as Error).message}`, { cause: err })
  }

  const str = (k: string) => (typeof raw[k] === 'string' ? raw[k] : '')
  const num = (k: string) => (typeof raw[k] === 'number' ? raw[k] : 0)

  return {
    origName: str('origName'),
    contentType: str('ct'),
    size: num('size'),
    md5: str('md5'),
    revision: num('revision'),
    store: str('store'),
    relPath: str('relPath'),
    fName: str('fName'),
    v: num('v'),
  }
}

/** Names a file attribute of one record. */
export interface DocumentRef {
  entity: string
  attribute: string
  id: number
}

/**
 * Downloads the content of a file attribute from GET /getDocument and returns the response body. A missing file
 * throws a NotFoundError. The content is not checked; see verifyFile.
 */
export async function getDocument(
  conn: Conn,
  ref: DocumentRef,
  signal?: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  if (!ref.entity || !ref.attribute || !ref.id) {
    throw new Error(`unitybase: getDocument needs an entity, an attribute and an ID, got ${JSON.stringify(ref)}`)
  }

  const q = new URLSearchParams({ entity: ref.entity, attribute: ref.attribute, ID: String(ref.id) })
  const resp = await conn.fetch(`${conn.baseUrl}/getDocument?${q}`, {
    headers: { Authorization: conn.authorization },
    signal,
  })
  if (!resp.ok) {
    throw errorFromResponse(resp.status, await resp.text())
  }

  if (resp.body === null) {
    throw new Error(`unitybase: getDocument ${ref.entity}.${ref.attribute} ${ref.id}: empty response`)
  }

  return resp.body
}

/**
 * Uploads a file to the temporary store of a record's file attribute with POST /setDocument, as DocNet's client does
 * before an insert or update, and returns the metadata to assign to the attribute in that insert or update, as JSON.
 * The record need not exist yet: its ID comes from addnew.
 */
export async function setDocument(
  conn: Conn,
  ref: DocumentRef & { origName: string },
  content: Uint8Array,
  signal?: AbortSignal,
): Promise<string> {
  const q = new URLSearchParams({
    entity: ref.entity,
    attribute: ref.attribute,
    id: String(ref.id),
    origName: ref.origName,
  })
  const resp = await conn.fetch(`${conn.baseUrl}/setDocument?${q}`, {
    method: 'POST',
    headers: { Authorization: conn.authorization, 'Content-Type': 'application/octet-stream' },
    body: content,
    signal,
  })
  const text = await resp.text()
  if (!resp.ok) throw errorFromResponse(resp.status, text)
  let answer: { success?: boolean; result?: unknown }
  try {
    answer = JSON.parse(text) as typeof answer
  } catch {
    throw new Error(`unitybase: setDocument ${ref.entity}.${ref.attribute} ${ref.id}: not JSON: ${text.slice(0, 200)}`)
  }
  if (!answer.result || typeof answer.result !== 'object') {
    throw new Error(`unitybase: setDocument ${ref.entity}.${ref.attribute} ${ref.id}: no file metadata`)
  }
  return JSON.stringify(answer.result)
}

/** Checks content against the size and MD5 in meta, and throws an IntegrityError on a mismatch. */
export function verifyFile(content: Uint8Array, meta: Pick<FileMeta, 'size' | 'md5'>): void {
  if (content.length !== meta.size) {
    throw new IntegrityError(`size ${content.length}, metadata says ${meta.size}`)
  }

  // UnityBase records files by MD5. It detects corruption, not tampering.
  const got = createHash('md5').update(content).digest('hex')
  if (got !== meta.md5) {
    throw new IntegrityError(`MD5 ${got}, metadata says ${meta.md5}`)
  }
}
