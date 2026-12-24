import { Entity, Fields } from 'remult'

/**
 * A file's content, stored once per MD5. Server-only: the API exposes no files, so scans never travel through
 * Remult's JSON API; the scan route reads them on the server.
 */
@Entity<StoredFile>('files', { allowApiCrud: false, allowApiRead: false })
export class StoredFile {
  /** The hex MD5 of the content, and the file's key. */
  @Fields.string()
  md5 = ''

  @Fields.integer()
  size = 0

  @Fields.string({ dbName: 'content_type' })
  contentType = ''

  @Fields.object<StoredFile, Buffer>({
    valueConverter: {
      fieldTypeInDb: 'bytea',
      // Remult turns values into their JSON form before toDb sees them; base64 keeps a Buffer intact.
      toJson: (v: Buffer) => v.toString('base64'),
      fromJson: (s: string) => Buffer.from(s, 'base64'),
      toDb: (v: Buffer) => v,
      fromDb: (v: Buffer) => v,
    },
  })
  content: Buffer = Buffer.alloc(0)

  @Fields.date({ dbName: 'stored_at' })
  storedAt = new Date(0)
}
