import { Remult, type DataProvider } from 'remult'
import { Appeal } from '../shared/Appeal.js'
import { StoredFile } from './StoredFile.js'

/** The entities whose tables the store needs. */
export const entities = [Appeal, StoredFile]

/** An appeal as the sync saves it: DocNet's ID and fields, without Suplika's ID or sync time. */
export interface AppealRecord {
  docnetId: number
  regNumber: string | null
  regDate: Date | null
  state: string
  modifiedAt: Date
  file: FileInfo | null
}

/** A main document's metadata as stored. */
export interface FileInfo {
  contentType: string
  size: number
  md5: string
  revision: number
}

/** Where a walk over DocNet's appeals continues from: the newest stored appeal. */
export interface Position {
  modifiedAt: Date
  docnetId: number
}

/** An appeal whose main document has metadata but no stored content. */
export interface PendingFile {
  appealId: string
  /** The appeal's ID in DocNet, to download the file by. */
  docnetId: number
  file: FileInfo
}

/** Suplika's store of appeals synced from DocNet and of their files' contents, over the given data provider. */
export class Store {
  readonly #db: DataProvider

  constructor(db: DataProvider) {
    this.#db = db
  }

  /** Creates the tables and columns the entities need and the database does not have yet. Drops nothing. */
  async ensureSchema(): Promise<void> {
    const remult = new Remult(this.#db)
    await this.#db.ensureSchema?.([remult.repo(Appeal).metadata, remult.repo(StoredFile).metadata])
  }

  /**
   * Saves appeals in one transaction, matching stored ones by DocNet ID: an appeal already stored keeps its ID and
   * gets the new fields.
   */
  async saveAppeals(appeals: AppealRecord[]): Promise<void> {
    if (appeals.length === 0) {
      return
    }

    const syncedAt = new Date()
    await this.#db.transaction(async (tx) => {
      await new Remult(tx).repo(Appeal).upsert(
        appeals.map((a) => ({
          where: { docnetId: a.docnetId },
          set: {
            regNumber: a.regNumber,
            regDate: a.regDate,
            state: a.state,
            modifiedAt: a.modifiedAt,
            syncedAt,
            fileContentType: a.file?.contentType ?? null,
            fileSize: a.file?.size ?? null,
            fileMd5: a.file?.md5 ?? null,
            fileRevision: a.file?.revision ?? null,
          },
        })),
      )
    })
  }

  /** Returns the modification time and DocNet ID of the newest stored appeal, or undefined for an empty store. */
  async position(): Promise<Position | undefined> {
    const a = await new Remult(this.#db).repo(Appeal).findFirst({}, { orderBy: { modifiedAt: 'desc', docnetId: 'desc' } })

    return a === undefined ? undefined : { modifiedAt: a.modifiedAt, docnetId: a.docnetId }
  }

  /**
   * Returns up to limit appeals whose main document has metadata but no stored content, most recently modified
   * first, leaving out the MD5s in exclude.
   */
  async pendingFiles(limit: number, exclude: ReadonlySet<string>): Promise<PendingFile[]> {
    const md5 = exclude.size > 0 ? { $ne: null, $nin: [...exclude] } : { $ne: null }
    const appeals = await new Remult(this.#db).repo(Appeal).find({
      where: { fileMd5: md5, scanStored: false },
      orderBy: { modifiedAt: 'desc', id: 'desc' },
      limit,
    })

    return appeals.map((a) => ({
      appealId: a.id,
      docnetId: a.docnetId,
      file: {
        contentType: a.fileContentType ?? '',
        size: a.fileSize ?? 0,
        md5: a.fileMd5 ?? '',
        revision: a.fileRevision ?? 0,
      },
    }))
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
}
