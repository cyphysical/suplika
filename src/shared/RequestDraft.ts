import { Entity, Fields } from 'remult'
import { v7 as uuidv7 } from 'uuid'

/**
 * A request to a provider saved in Suplika and not yet created in DocNet: the letter as the executor left it on the
 * request page, with the provider chosen. Creating it in DocNet removes it.
 */
@Entity<RequestDraft>('request_drafts', { allowApiCrud: true, defaultOrderBy: { updatedAt: 'desc' } })
export class RequestDraft {
  @Fields.id({ idFactory: () => uuidv7() })
  id = ''

  @Fields.string({ dbName: 'appeal_id' })
  appealId = ''

  /** The provider in Suplika, if one is chosen. */
  @Fields.string({ dbName: 'provider_id', allowNull: true })
  providerId: string | null = null

  @Fields.string()
  addressee = ''

  @Fields.string()
  body = ''

  @Fields.string()
  annex = ''

  @Fields.string({ dbName: 'signer_position' })
  signerPosition = ''

  @Fields.string({ dbName: 'signer_name' })
  signerName = ''

  @Fields.string()
  executor = ''

  @Fields.createdAt({ dbName: 'created_at' })
  createdAt = new Date()

  @Fields.updatedAt({ dbName: 'updated_at' })
  updatedAt = new Date()
}
