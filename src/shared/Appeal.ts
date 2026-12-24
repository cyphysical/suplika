import { Entity, Fields } from 'remult'
import { v7 as uuidv7 } from 'uuid'

/**
 * A citizen's appeal as synced from DocNet: what the DocNet client returns for it, without personal or text fields
 * and without the original file name. The API serves it read-only; only the sync writes it, on the server.
 */
@Entity<Appeal>('appeals', {
  allowApiCrud: false,
  allowApiRead: true,
  defaultOrderBy: { modifiedAt: 'desc', id: 'desc' },
})
export class Appeal {
  /** Suplika's own ID, a UUIDv7 assigned on the first save. */
  @Fields.id({ idFactory: () => uuidv7() })
  id = ''

  /**
   * The ID of the record in DocNet the appeal was synced from. Saving matches appeals by it. It stays on the server:
   * DocNet's IDs do not leave the store as identifiers of Suplika's records.
   */
  @Fields.number({
    dbName: 'docnet_id',
    includeInApi: false,
    // DocNet's IDs exceed 2^32, which integer fields store as integer, but stay far below 2^53.
    valueConverter: { fieldTypeInDb: 'bigint', fromDb: (v: string | number) => Number(v) },
  })
  docnetId = 0

  /** Null while the appeal is not registered. */
  @Fields.string({ dbName: 'reg_number', allowNull: true })
  regNumber: string | null = null

  /** Null while the appeal is not registered. */
  @Fields.date({ dbName: 'reg_date', allowNull: true })
  regDate: Date | null = null

  /** The workflow state in DocNet, such as ONCONSIDERATION. */
  @Fields.string()
  state = ''

  @Fields.date({ dbName: 'modified_at' })
  modifiedAt = new Date(0)

  /** When Suplika last saved the appeal. */
  @Fields.date({ dbName: 'synced_at' })
  syncedAt = new Date(0)

  /** The main document's metadata; all null when the appeal has none. */
  @Fields.string({ dbName: 'file_content_type', allowNull: true })
  fileContentType: string | null = null

  @Fields.integer({ dbName: 'file_size', allowNull: true })
  fileSize: number | null = null

  @Fields.string({ dbName: 'file_md5', allowNull: true })
  fileMd5: string | null = null

  @Fields.integer({ dbName: 'file_revision', allowNull: true })
  fileRevision: number | null = null

  /** Whether the main document's content is stored. */
  @Fields.boolean({
    sqlExpression: () => 'exists (select 1 from files f where f.md5 = appeals.file_md5)',
  })
  scanStored = false
}
