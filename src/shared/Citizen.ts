import { Entity, Fields } from 'remult'
import { v7 as uuidv7 } from 'uuid'

/**
 * A citizen appeals come from, as imported from DocNet's register (cdn_person). Holds personal data: Suplika runs
 * inside the regulator's protected perimeter. The API serves it read-only; only imports write it, on the server.
 */
@Entity<Citizen>('citizens', {
  allowApiCrud: false,
  allowApiRead: true,
  defaultOrderBy: { fullName: 'asc', id: 'asc' },
})
export class Citizen {
  /** Suplika's own ID, a UUIDv7 assigned on the first save. */
  @Fields.id({ idFactory: () => uuidv7() })
  id = ''

  /** The ID of the record in DocNet. Imports match citizens by it; it stays on the server. */
  @Fields.number({
    dbName: 'docnet_id',
    includeInApi: false,
    valueConverter: { fieldTypeInDb: 'bigint', fromDb: (v: string | number) => Number(v) },
  })
  docnetId = 0

  @Fields.string({ dbName: 'last_name' })
  lastName = ''

  @Fields.string({ dbName: 'first_name' })
  firstName = ''

  @Fields.string({ dbName: 'middle_name' })
  middleName = ''

  /** The full name as DocNet writes it; what the screens show and search. */
  @Fields.string({ dbName: 'full_name' })
  fullName = ''

  /** YYYY-MM-DD, or null when not known. */
  @Fields.string({ dbName: 'birth_date', allowNull: true })
  birthDate: string | null = null

  /** DocNet's code: F for a woman, M for a man, ? when not specified. */
  @Fields.string()
  gender = '?'

  /** Postal code. */
  @Fields.string({ dbName: 'postal_code', allowNull: true })
  postalCode: string | null = null

  /** The oblast or raion. */
  @Fields.string({ dbName: 'region', allowNull: true })
  region: string | null = null

  /** The town or village. */
  @Fields.string({ dbName: 'locality', allowNull: true })
  locality: string | null = null

  /** The district as typed in DocNet. */
  @Fields.string({ dbName: 'district', allowNull: true })
  district: string | null = null

  /** The street with its type. */
  @Fields.string({ dbName: 'street', allowNull: true })
  street: string | null = null

  @Fields.string({ dbName: 'building', allowNull: true })
  building: string | null = null

  /** The building's block (корпус). */
  @Fields.string({ dbName: 'housing', allowNull: true })
  housing: string | null = null

  /** The apartment or room, with its type. */
  @Fields.string({ dbName: 'room', allowNull: true })
  room: string | null = null

  /** The whole address as one line. */
  @Fields.string({ dbName: 'address', allowNull: true })
  address: string | null = null

  /** Phone numbers, comma-separated. */
  @Fields.string({ dbName: 'phones', allowNull: true })
  phones: string | null = null

  /** Email addresses, comma-separated. */
  @Fields.string({ dbName: 'emails', allowNull: true })
  emails: string | null = null

  /** When Suplika last imported the citizen. */
  @Fields.date({ dbName: 'imported_at' })
  importedAt = new Date(0)

  /** How many stored appeals are assigned to the citizen. */
  @Fields.integer({
    sqlExpression: () => '(select count(*) from appeals a where a.citizen_id = citizens.id)',
  })
  appealCount = 0
}

/** The genders DocNet's register knows, by code, with DocNet's names (enum CDN_SEXTYPE). */
export const genders: Record<string, string> = { F: 'Жінка', M: 'Чоловік', '?': 'Не вказано' }

/** The codes a search may filter by. */
export const searchableGenders = ['F', 'M'] as const
