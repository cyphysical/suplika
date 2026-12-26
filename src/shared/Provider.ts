import { Entity, Fields } from 'remult'
import { v7 as uuidv7 } from 'uuid'

const bigint = { fieldTypeInDb: 'bigint', fromDb: (v: string | number) => Number(v) }

/**
 * A provider the department sends requests to: an organization from DocNet's directory of correspondents
 * (cdn_organization). Suplika holds those the department has written to, with how often, and those found by a search.
 * The API serves it read-only; only reads from DocNet write it, on the server.
 */
@Entity<Provider>('providers', {
  allowApiCrud: false,
  allowApiRead: true,
  defaultOrderBy: { requestCount: 'desc', name: 'asc' },
})
export class Provider {
  @Fields.id({ idFactory: () => uuidv7() })
  id = ''

  /** The organization's ID in DocNet; it stays on the server. */
  @Fields.number({ dbName: 'docnet_id', includeInApi: false, valueConverter: bigint })
  docnetId = 0

  /** The short name, as a letter's addressee: «ПрАТ «Київстар»». */
  @Fields.string()
  name = ''

  @Fields.string({ dbName: 'full_name', allowNull: true })
  fullName: string | null = null

  /** The code in ЄДРПОУ. */
  @Fields.string({ allowNull: true })
  edrpou: string | null = null

  @Fields.string({ allowNull: true })
  address: string | null = null

  /** How many requests the department has sent it in DocNet, as of the last refresh. */
  @Fields.integer({ dbName: 'request_count' })
  requestCount = 0

  @Fields.date({ dbName: 'imported_at' })
  importedAt = new Date(0)
}
