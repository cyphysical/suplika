import { Entity, Fields } from 'remult'
import { v7 as uuidv7 } from 'uuid'

const bigint = { fieldTypeInDb: 'bigint', fromDb: (v: string | number) => Number(v) }

/**
 * A request to a provider about an appeal, as DocNet has it: an outgoing document of kind «Запит до операторів ЗВГ».
 * Read and replaced with its appeal, like resolutions; the API serves it read-only.
 */
@Entity<Request>('requests', { allowApiCrud: false, allowApiRead: true, defaultOrderBy: { position: 'asc' } })
export class Request {
  @Fields.id({ idFactory: () => uuidv7() })
  id = ''

  /** The outgoing document's ID in DocNet; it stays on the server. */
  @Fields.number({ dbName: 'docnet_id', includeInApi: false, valueConverter: bigint })
  docnetId = 0

  @Fields.string({ dbName: 'appeal_id' })
  appealId = ''

  /** DocNet's order of the appeal's requests: oldest first. */
  @Fields.integer()
  position = 0

  /** DocNet's workflow state: NEW, ONRECONCILIATION, ONSENDING, SENT and others. */
  @Fields.string()
  state = ''

  /** The number DocNet gives a draft, «Вих - 002526 / 2026». */
  @Fields.string({ dbName: 'draft_number', allowNull: true })
  draftNumber: string | null = null

  @Fields.string({ dbName: 'reg_number', allowNull: true })
  regNumber: string | null = null

  @Fields.date({ dbName: 'reg_date', allowNull: true })
  regDate: Date | null = null

  @Fields.date({ dbName: 'created_at' })
  createdAt = new Date(0)

  @Fields.string({ allowNull: true })
  addressee: string | null = null

  /** The short note, «запит П-7». */
  @Fields.string({ allowNull: true })
  note: string | null = null

  @Fields.string({ dbName: 'delivery_way', allowNull: true })
  deliveryWay: string | null = null

  @Fields.boolean({ dbName: 'has_letter' })
  hasLetter = false
}
