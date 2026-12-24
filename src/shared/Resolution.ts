import { Entity, Fields } from 'remult'

/**
 * A resolution on an appeal as imported from DocNet (doc_resolution): the head's, which assigns the appeal, or an
 * executor's, which passes their part on. It exists only with its appeal: importing or refreshing an appeal replaces
 * all of its resolutions, and deleting the appeal deletes them. The API serves it read-only.
 */
@Entity<Resolution>('resolutions', {
  allowApiCrud: false,
  allowApiRead: true,
  defaultOrderBy: { appealId: 'asc', position: 'asc' },
})
export class Resolution {
  /** Suplika's ID, new on every import of the appeal. */
  @Fields.string()
  id = ''

  @Fields.string({ dbName: 'appeal_id' })
  appealId = ''

  /** The executor entry this resolution delegates from; null for a top-level one, such as the head's. */
  @Fields.string({ dbName: 'parent_executor_id', allowNull: true })
  parentExecutorId: string | null = null

  /** DocNet's order of the appeal's resolutions. */
  @Fields.integer()
  position = 0

  /** The workflow state in DocNet: NEW for a draft, then SIGNED, then CLOSED. */
  @Fields.string()
  state = ''

  @Fields.string({ allowNull: true })
  text: string | null = null

  /** The deadline, a day as YYYY-MM-DD. */
  @Fields.string({ dbName: 'execution_term', allowNull: true })
  executionTerm: string | null = null

  /** Who signs it, as DocNet captions them. */
  @Fields.string({ allowNull: true })
  signer: string | null = null

  @Fields.date({ dbName: 'signed_at', allowNull: true })
  signedAt: Date | null = null

  @Fields.date({ dbName: 'made_at', allowNull: true })
  madeAt: Date | null = null
}

/** Someone a resolution assigns (doc_executor), with their role. Replaced with its resolution. */
@Entity<ResolutionExecutor>('resolution_executors', {
  allowApiCrud: false,
  allowApiRead: true,
  defaultOrderBy: { resolutionId: 'asc', position: 'asc' },
})
export class ResolutionExecutor {
  @Fields.string()
  id = ''

  @Fields.string({ dbName: 'resolution_id' })
  resolutionId = ''

  @Fields.string({ dbName: 'appeal_id' })
  appealId = ''

  /** Responsible first, then by role. */
  @Fields.integer()
  position = 0

  /** MAIN, COEXECUTOR, CONTROLLER or INFO. */
  @Fields.string()
  role = ''

  /** Whether they answer for the resolution's item. */
  @Fields.boolean()
  responsible = false

  /** The person, as a Suplika executor; null for a unit without a person. */
  @Fields.string({ dbName: 'executor_id', allowNull: true })
  executorId: string | null = null

  /** The unit as DocNet captions it, when no person is named; else null, and the name is the executor's. */
  @Fields.string({ allowNull: true })
  unit: string | null = null

  /** The workflow state in DocNet, such as ONEXECUTION, EXECUTED or DELEGATED. */
  @Fields.string({ allowNull: true })
  state: string | null = null

  @Fields.date({ dbName: 'executed_at', allowNull: true })
  executedAt: Date | null = null
}
