import { IntegrityError, NotFoundError, verifyFile } from '../docnet/index.js'
import { errorMessage } from './errors.js'
import type { FileInfo } from './store.js'

/** Where scans come from. The DocNet client satisfies it; tests use a fake. */
export interface ScanSource {
  appealDocument(appealId: number, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>>
}

/** Where scans are kept. The Store satisfies it; tests use a fake. */
export interface ScanStore {
  file(md5: string): Promise<{ contentType: string; content: Buffer } | undefined>
  storeFile(info: FileInfo, content: Buffer): Promise<void>
}

/** The appeal whose scan is wanted: Suplika's ID for the log, DocNet's to download by, and its document metadata. */
export interface ScanRequest {
  appealId: string
  docnetId: number
  file: FileInfo
}

/**
 * Returns appeals' scans from the store, downloading one from DocNet the first time it is wanted. A download is
 * checked against the appeal's size and MD5 before it is stored; simultaneous requests for one file share a download.
 * A failed download is logged, not stored, and tried again on the next request.
 */
export class Scans {
  readonly #src: ScanSource
  readonly #store: ScanStore
  readonly #log: (message: string) => void
  readonly #downloads = new Map<string, Promise<void>>()

  constructor(src: ScanSource, store: ScanStore, log: (message: string) => void) {
    this.#src = src
    this.#store = store
    this.#log = log
  }

  /**
   * Returns the scan's content type and content. Throws NotFoundError when DocNet does not have the file,
   * IntegrityError when it does not match, and DocNet's other errors as they are.
   */
  async scan(r: ScanRequest): Promise<{ contentType: string; content: Buffer }> {
    const stored = await this.#store.file(r.file.md5)
    if (stored !== undefined) {
      return stored
    }

    let download = this.#downloads.get(r.file.md5)
    if (download === undefined) {
      download = this.#download(r).finally(() => this.#downloads.delete(r.file.md5))
      this.#downloads.set(r.file.md5, download)
    }
    await download

    const file = await this.#store.file(r.file.md5)
    if (file === undefined) {
      throw new Error(`scans: the file of appeal ${r.appealId} was stored but cannot be read back`)
    }

    return file
  }

  async #download(r: ScanRequest): Promise<void> {
    try {
      const body = await this.#src.appealDocument(r.docnetId)
      const content = Buffer.from(await new Response(body).arrayBuffer())
      verifyFile(content, r.file)
      await this.#store.storeFile(r.file, content)
      this.#log(`scans: stored the file of appeal ${r.appealId}, ${content.length} bytes`)
    } catch (err) {
      const kind = err instanceof NotFoundError || err instanceof IntegrityError ? '' : ' (DocNet error)'
      this.#log(`scans: the file of appeal ${r.appealId} not stored${kind}: ${errorMessage(err)}`)
      throw err
    }
  }
}

/** The scan request for a stored appeal, or undefined when it has no main document. */
export function scanRequest(appeal: {
  id: string
  docnetId: number
  fileMd5: string | null
  fileContentType: string | null
  fileSize: number | null
  fileRevision: number | null
}): ScanRequest | undefined {
  if (appeal.fileMd5 === null) {
    return undefined
  }

  return {
    appealId: appeal.id,
    docnetId: appeal.docnetId,
    file: {
      contentType: appeal.fileContentType ?? 'application/octet-stream',
      size: appeal.fileSize ?? 0,
      md5: appeal.fileMd5,
      revision: appeal.fileRevision ?? 0,
    },
  }
}
