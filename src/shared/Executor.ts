import { Entity, Fields } from 'remult'
import { v7 as uuidv7 } from 'uuid'

/**
 * A staff member who executes appeals, as imported from DocNet (org_employee) with the appeals assigned to them. The
 * API serves it read-only; only imports write it, on the server. Who may see executors and their appeals is to be
 * settled by roles later.
 */
@Entity<Executor>('executors', {
  allowApiCrud: false,
  allowApiRead: true,
  defaultOrderBy: { fullName: 'asc', id: 'asc' },
})
export class Executor {
  /** Suplika's own ID, a UUIDv7 assigned on the first save. */
  @Fields.id({ idFactory: () => uuidv7() })
  id = ''

  /** The ID of the person in DocNet. Imports match executors by it; it stays on the server. */
  @Fields.number({
    dbName: 'docnet_id',
    includeInApi: false,
    valueConverter: { fieldTypeInDb: 'bigint', fromDb: (v: string | number) => Number(v) },
  })
  docnetId = 0

  /** The DocNet user the person signs in as, for mapping Suplika's users to executors later. Stays on the server. */
  @Fields.number({
    dbName: 'docnet_user_id',
    allowNull: true,
    includeInApi: false,
    // Null passes through as null; Remult's converter type has no room for it.
    valueConverter: {
      fieldTypeInDb: 'bigint',
      fromDb: (v: string | number | null) => (v === null ? v : Number(v)) as number,
    },
  })
  docnetUserId: number | null = null

  @Fields.string({ dbName: 'full_name' })
  fullName = ''

  /** The last name with initials. */
  @Fields.string({ dbName: 'short_name' })
  shortName = ''

  /** The positions the person holds, each with its unit, separated by «; ». */
  @Fields.string()
  positions = ''

  /** When Suplika last imported the executor. */
  @Fields.date({ dbName: 'imported_at' })
  importedAt = new Date(0)

  /**
   * How many stored appeals the person executes in DocNet, is assigned in Suplika, or is named in by a resolution, in
   * any role.
   */
  @Fields.integer({
    sqlExpression: () =>
      '(select count(*) from appeals a where a.executor_id = executors.id or a.assigned_executor_id = executors.id ' +
      'or exists (select 1 from resolution_executors re where re.appeal_id = a.id and re.executor_id = executors.id))',
  })
  appealCount = 0

  /**
   * The person's workload: stored appeals not yet closed whose current executor they are, assigned in Suplika or else
   * in DocNet.
   */
  @Fields.integer({
    dbName: 'open_appeal_count',
    sqlExpression: () =>
      "(select count(*) from appeals a where a.state <> 'CLOSED' " +
      'and coalesce(a.assigned_executor_id, a.executor_id) = executors.id)',
  })
  openAppealCount = 0
}
