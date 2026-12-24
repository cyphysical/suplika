import { Remult, type DataProvider } from 'remult'
import { Appeal } from '../shared/Appeal.js'
import { StoredFile } from './StoredFile.js'

/** The entities whose tables the store needs. */
export const entities = [Appeal, StoredFile]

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

    const importedAt = new Date()
    await this.#db.transaction(async (tx) => {
      await new Remult(tx).repo(Appeal).upsert(
        appeals.map((a) => ({
          where: { docnetId: a.docnetId },
          set: {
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
    })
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

      const md5s = [...new Set(doomed.flatMap((a) => (a.fileMd5 === null ? [] : [a.fileMd5])))]
      const stillUsed = new Set((await appeals.find({ where: { fileMd5: { $in: md5s } } })).map((a) => a.fileMd5))
      const unused = md5s.filter((m) => !stillUsed.has(m))
      if (unused.length > 0) {
        await remult.repo(StoredFile).deleteMany({ where: { md5: { $in: unused } } })
      }
    })

    return deleted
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
