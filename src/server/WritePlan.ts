import { Entity, Fields } from 'remult'

/**
 * A planned write to DocNet: what DocNet held, when a change was proposed, in the fields the change will set. The write
 * compares it with DocNet again before writing and refuses if anything changed, so it never overwrites a change nobody
 * here saw. One per proposal (the assistant's tool call); server-only, as it holds DocNet's IDs.
 */
@Entity<WritePlan>('write_plans', { allowApiCrud: false, allowApiRead: false })
export class WritePlan {
  /** The proposal's ID: the assistant's tool call ID. */
  @Fields.string()
  id = ''

  /** The appeal's Suplika ID. */
  @Fields.string({ dbName: 'appeal_id' })
  appealId = ''

  /** What the write expects DocNet to hold, as JSON. */
  @Fields.json()
  expected: Record<string, unknown> = {}

  @Fields.date({ dbName: 'planned_at' })
  plannedAt = new Date(0)
}
