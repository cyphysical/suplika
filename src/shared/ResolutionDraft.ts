import { Entity, Fields } from 'remult'
import { v7 as uuidv7 } from 'uuid'

/** An executor's role in a resolution, as DocNet's execRole names it. */
export type ResolutionRole = 'MAIN' | 'COEXECUTOR' | 'CONTROLLER' | 'INFO'

export const resolutionRoles: readonly ResolutionRole[] = ['MAIN', 'COEXECUTOR', 'CONTROLLER', 'INFO']

/** Someone the draft assigns: a stored executor, their role, and whether they answer for the resolution. */
export interface DraftExecutor {
  executorId: string
  role: ResolutionRole
  responsible: boolean
}

/** What a person or the assistant writes into a draft; the server checks it and fills in what is left out. */
export interface DraftInput {
  text?: string
  /** A day as YYYY-MM-DD. */
  executionTerm?: string
  executors: DraftExecutor[]
}

/**
 * The text most of the department's resolution templates in DocNet use (12 of 15, 2026-12-26). Templates themselves
 * are not imported: the text, term and executors are written in Suplika, by hand or through the assistant.
 */
export const defaultResolutionText = 'Прошу опрацювати встановленим порядком'

/** The templates' term: 14 calendar days from signing, a day less than the law's 15. */
export const defaultTermDays = 14

/** The default term counted from a day, as YYYY-MM-DD in local time. */
export function defaultTerm(from = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + defaultTermDays)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * A resolution written in Suplika and not yet sent to DocNet: at most one per appeal. Its shape follows DocNet's draft
 * resolution (state NEW), so sending it later maps field to field. Its responsible executor is the appeal's executor
 * assigned in Suplika. The API serves it read-only; AppealsController writes it.
 */
@Entity<ResolutionDraft>('resolution_drafts', {
  allowApiCrud: false,
  allowApiRead: true,
})
export class ResolutionDraft {
  @Fields.id({ idFactory: () => uuidv7() })
  id = ''

  @Fields.string({ dbName: 'appeal_id' })
  appealId = ''

  @Fields.string()
  text = ''

  /** A day as YYYY-MM-DD. */
  @Fields.string({ dbName: 'execution_term' })
  executionTerm = ''

  /** Responsible first, then in the order written. */
  @Fields.json()
  executors: DraftExecutor[] = []

  @Fields.date({ dbName: 'created_at' })
  createdAt = new Date(0)

  @Fields.date({ dbName: 'updated_at' })
  updatedAt = new Date(0)
}
