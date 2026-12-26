import { Entity, Fields } from 'remult'

/**
 * How far a fetch from DocNet has reached, by DocNet's clock: the next fetch starts there. Kept apart from the records,
 * whose times move when a page refreshes them. Server-only.
 */
@Entity<SyncMark>('sync_marks', { allowApiCrud: false, allowApiRead: false })
export class SyncMark {
  /** What was fetched, such as «new-appeals». */
  @Fields.string()
  id = ''

  /** The latest modification time in DocNet among the records the fetches have read. */
  @Fields.date({ dbName: 'reached' })
  reached = new Date(0)
}
