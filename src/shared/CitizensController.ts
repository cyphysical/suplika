import { BackendMethod } from 'remult'
import type { ImportStatus } from './ImportController.js'

/** A citizen found in DocNet for import. */
export interface ListedCitizen {
  /** DocNet's ID, to select the citizen for import. */
  docnetId: number
  /** Suplika's ID, when the citizen is stored. */
  citizenId?: string
  fullName: string
  /** YYYY-MM-DD. */
  birthDate: string | null
  /** DocNet's code: F, M, or ? when not specified. */
  gender: string
  /** The address as one line, or null when DocNet has none. */
  address: string | null
  status: ImportStatus
}

/** The result of a search: the citizens found, and whether DocNet has more than were shown. */
export interface CitizenSearch {
  citizens: ListedCitizen[]
  more: boolean
}

/** What the controller needs from the server. The server's CitizenImporter implements it. */
export interface CitizensApi {
  search(name: string, gender?: string): Promise<CitizenSearch>
  importSelected(docnetIds: number[]): Promise<{ imported: number; appealsLinked: number; found: CitizenSearch }>
  refresh(citizenIds: string[], maxAgeSeconds?: number): Promise<{ refreshed: number }>
}

/** A citizen found in DocNet's register and stored in Suplika, to pick for an appeal. */
export interface FoundCitizen {
  citizenId: string
  fullName: string
  /** YYYY-MM-DD. */
  birthDate: string | undefined
  address: string | undefined
  /** How many of their appeals DocNet has, to tell namesakes apart. */
  appealsInDocNet: number
}

/** What the controller needs to search DocNet's register. The server's DocnetLookups implements it. */
export interface CitizenLookups {
  findCitizens(name: string, limit: number): Promise<{ citizens: FoundCitizen[]; more: boolean }>
}

/** What the controller needs from the store. The server's Store implements it. */
export interface CitizensStore {
  deleteCitizens(ids: string[]): Promise<number>
}

/** Finds citizens in DocNet, imports the selected ones, and deletes stored ones. The methods run on the server. */
export class CitizensController {
  /** Set by the server before it serves requests. */
  static importer: CitizensApi | undefined
  /** Set by the server before it serves requests. */
  static store: CitizensStore | undefined
  /** Set by the server before it serves requests. */
  static lookups: CitizenLookups | undefined

  /**
   * Finds citizens in DocNet's register whose full name contains name, at most 20, and stores them in Suplika, so one
   * can be picked for an appeal.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'citizens' })
  static async find(name: string): Promise<{ citizens: FoundCitizen[]; more: boolean }> {
    if (CitizensController.lookups === undefined) {
      throw new Error('citizens: the server has not set CitizensController.lookups')
    }
    return CitizensController.lookups.findCitizens(name, 20)
  }

  /**
   * Deletes the citizens with the given Suplika IDs from Suplika, and returns how many it deleted. Their appeals lose
   * the citizen until they are imported again. DocNet keeps them.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'citizens' })
  static async deleteCitizens(ids: string[]): Promise<number> {
    if (CitizensController.store === undefined) {
      throw new Error('citizens: the server has not set CitizensController.store')
    }

    return CitizensController.store.deleteCitizens(ids)
  }

  /**
   * Reads the stored citizens with these Suplika IDs from DocNet again. With maxAgeSeconds, only those last read longer
   * ago than that, as a page does when it opens. Returns how many it refreshed.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'citizens' })
  static async refresh(citizenIds: string[], maxAgeSeconds?: number): Promise<{ refreshed: number }> {
    return api().refresh(citizenIds, maxAgeSeconds)
  }

  /** Searches DocNet's register by name, and by gender code (F or M) when given, and stores nothing. */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'citizens' })
  static async search(name: string, gender?: string): Promise<CitizenSearch> {
    return api().search(name, gender)
  }

  /**
   * Stores the selected citizens of the latest search, assigns them to stored appeals that DocNet links to them and
   * that had no citizen, and returns the counts and the latest search with updated statuses.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'citizens' })
  static async importSelected(
    docnetIds: number[],
  ): Promise<{ imported: number; appealsLinked: number; found: CitizenSearch }> {
    return api().importSelected(docnetIds)
  }
}

function api(): CitizensApi {
  if (CitizensController.importer === undefined) {
    throw new Error('citizens: the server has not set CitizensController.importer')
  }

  return CitizensController.importer
}
