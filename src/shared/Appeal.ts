import { Entity, Fields } from 'remult'
import { v7 as uuidv7 } from 'uuid'

/**
 * A citizen's appeal as imported from DocNet: what the DocNet client returns for it, without personal or text fields
 * and without the original file name. The API serves it read-only; only the import writes it, on the server.
 */
@Entity<Appeal>('appeals', {
  allowApiCrud: false,
  allowApiRead: true,
  defaultOrderBy: { modifiedAt: 'desc', id: 'desc' },
})
export class Appeal {
  /** Suplika's own ID, a UUIDv7 assigned on the first save. */
  @Fields.id({ idFactory: () => uuidv7() })
  id = ''

  /**
   * The ID of the record in DocNet the appeal was imported from. Importing matches appeals by it. It stays on the server:
   * DocNet's IDs do not leave the store as identifiers of Suplika's records.
   */
  @Fields.number({
    dbName: 'docnet_id',
    includeInApi: false,
    // DocNet's IDs exceed 2^32, which integer fields store as integer, but stay far below 2^53.
    valueConverter: { fieldTypeInDb: 'bigint', fromDb: (v: string | number) => Number(v) },
  })
  docnetId = 0

  /** Null while the appeal is not registered. */
  @Fields.string({ dbName: 'reg_number', allowNull: true })
  regNumber: string | null = null

  /** Null while the appeal is not registered. */
  @Fields.date({ dbName: 'reg_date', allowNull: true })
  regDate: Date | null = null

  /** The workflow state in DocNet, such as ONCONSIDERATION. */
  @Fields.string()
  state = ''

  @Fields.date({ dbName: 'modified_at' })
  modifiedAt = new Date(0)

  /** When Suplika last imported the appeal. */
  @Fields.date({ dbName: 'imported_at' })
  importedAt = new Date(0)

  /** The appeal type's name, such as «Лист». */
  @Fields.string({ dbName: 'appeal_type', allowNull: true })
  appealType: string | null = null

  /** The staff member executing the appeal, or else the responsible position, as DocNet captions them. */
  @Fields.string({ allowNull: true })
  executor: string | null = null

  /** The execution deadline, a day as YYYY-MM-DD; null when there is none. */
  @Fields.string({ dbName: 'execution_term', allowNull: true })
  executionTerm: string | null = null

  /** The DocNet ID of the person executing the appeal; null when only a position, or nobody, is assigned. */
  @Fields.number({
    dbName: 'docnet_executor_id',
    allowNull: true,
    includeInApi: false,
    // Null passes through as null; Remult's converter type has no room for it.
    valueConverter: {
      fieldTypeInDb: 'bigint',
      fromDb: (v: string | number | null) => (v === null ? v : Number(v)) as number,
    },
  })
  docnetExecutorId: number | null = null

  /** Suplika's ID of the executor, imported with the appeal; null when only a position, or nobody, is assigned. */
  @Fields.string({ dbName: 'executor_id', allowNull: true })
  executorId: string | null = null

  /**
   * Who the appeal is on consideration with (usually the head): the person who considered it, else the person it was
   * sent to, as DocNet captions them; before it is sent, the post it will go to. Null when DocNet names nobody.
   */
  @Fields.string({ dbName: 'considered_by', allowNull: true })
  consideredBy: string | null = null

  /** The DocNet ID of that person; null while only a post, or nobody, is known. */
  @Fields.number({
    dbName: 'docnet_considered_by_id',
    allowNull: true,
    includeInApi: false,
    // Null passes through as null; Remult's converter type has no room for it.
    valueConverter: {
      fieldTypeInDb: 'bigint',
      fromDb: (v: string | number | null) => (v === null ? v : Number(v)) as number,
    },
  })
  docnetConsideredById: number | null = null

  /** Suplika's ID of that person as an executor; null when they are not stored. */
  @Fields.string({ dbName: 'considered_by_id', allowNull: true })
  consideredById: string | null = null

  /** The DocNet ID of the citizen DocNet links the appeal to; null when there is none. Stays on the server. */
  @Fields.number({
    dbName: 'docnet_citizen_id',
    allowNull: true,
    includeInApi: false,
    // Null passes through as null; Remult's converter type has no room for it.
    valueConverter: {
      fieldTypeInDb: 'bigint',
      fromDb: (v: string | number | null) => (v === null ? v : Number(v)) as number,
    },
  })
  docnetCitizenId: number | null = null

  /**
   * Suplika's ID of the citizen the appeal comes from: the one DocNet links it to, unless someone assigned another in
   * Suplika. Null when the citizen is not known.
   */
  @Fields.string({ dbName: 'citizen_id', allowNull: true })
  citizenId: string | null = null

  /**
   * When a different citizen was assigned in Suplika; null while the appeal keeps DocNet's. Imports leave such an
   * assignment alone, and it is what an export to DocNet will send.
   */
  @Fields.date({ dbName: 'citizen_assigned_at', allowNull: true })
  citizenAssignedAt: Date | null = null

  /** The executor's full name, while the executor is stored; executor keeps DocNet's caption. */
  @Fields.string({
    allowNull: true,
    sqlExpression: () => '(select e.full_name from executors e where e.id = appeals.executor_id)',
  })
  executorName: string | null = null

  /** The full name of the person the appeal is on consideration with, while they are stored. */
  @Fields.string({
    allowNull: true,
    sqlExpression: () => '(select e.full_name from executors e where e.id = appeals.considered_by_id)',
  })
  consideredByName: string | null = null

  /** The assigned citizen's full name, for the list. */
  @Fields.string({
    allowNull: true,
    sqlExpression: () => '(select c.full_name from citizens c where c.id = appeals.citizen_id)',
  })
  citizenName: string | null = null

  /** How many resolutions the appeal has, the head's and the delegations under it. */
  @Fields.integer({
    sqlExpression: () => '(select count(*) from resolutions r where r.appeal_id = appeals.id)',
  })
  resolutionCount = 0

  /** The state of the appeal's first top-level resolution, such as NEW or SIGNED; null when it has none. */
  @Fields.string({
    allowNull: true,
    sqlExpression: () =>
      '(select r.state from resolutions r where r.appeal_id = appeals.id and r.parent_executor_id is null ' +
      'order by r.position limit 1)',
  })
  resolutionState: string | null = null

  /** The main document's metadata; all null when the appeal has none. */
  /** The DocNet ID of the appeal's group of questions («Група питань»); it stays on the server. */
  @Fields.number({
    dbName: 'docnet_question_group_id',
    allowNull: true,
    includeInApi: false,
    valueConverter: {
      fieldTypeInDb: 'bigint',
      fromDb: (v: string | number | null) => (v === null ? v : Number(v)) as number,
    },
  })
  docnetQuestionGroupId: number | null = null

  /** The DocNet ID of the appeal's main question («Питання»); it stays on the server. */
  @Fields.number({
    dbName: 'docnet_question_id',
    allowNull: true,
    includeInApi: false,
    valueConverter: {
      fieldTypeInDb: 'bigint',
      fromDb: (v: string | number | null) => (v === null ? v : Number(v)) as number,
    },
  })
  docnetQuestionId: number | null = null

  /** The DocNet IDs of all the appeal's questions, separated by commas; it stays on the server. */
  @Fields.string({ dbName: 'docnet_question_ids', allowNull: true, includeInApi: false })
  docnetQuestionIds: string | null = null

  /** The group of questions' code and name, from Suplika's copy of the classifier; null if it is not there. */
  @Fields.string({
    dbName: 'question_group_name',
    allowNull: true,
    sqlExpression: () =>
      "(select g.code || ' ' || g.name from question_groups g where g.docnet_id = appeals.docnet_question_group_id)",
  })
  questionGroupName: string | null = null

  /**
   * The main question («Основне питання»): its code and name, from Suplika's copy of the classifier; null if it is not
   * there.
   */
  @Fields.string({
    dbName: 'question_name',
    allowNull: true,
    sqlExpression: () =>
      "(select q.code || ' ' || q.name from questions q where q.docnet_id = appeals.docnet_question_id)",
  })
  questionName: string | null = null

  /** All the appeal's questions («Питання»), the main one among them, by code and name, one per line. */
  @Fields.string({
    dbName: 'question_names',
    allowNull: true,
    sqlExpression: () =>
      "(select string_agg(q.code || ' ' || q.name, E'\\n' order by q.code) from questions q " +
      "where q.docnet_id = any(string_to_array(appeals.docnet_question_ids, ',')::bigint[]))",
  })
  questionNames: string | null = null

  /** «Короткий зміст»: in the department's practice it starts with the chosen subtopic, such as «МЗ_0301_3_01_…». */
  @Fields.string({ allowNull: true })
  summary: string | null = null

  /** The citizen's «Категорія» as the appeal records it, such as «Багатодітна сім'я». */
  @Fields.string({ dbName: 'citizen_category', allowNull: true })
  citizenCategory: string | null = null

  /** The citizen's «Соціальний стан» as the appeal records it, such as «Пенсіонер». */
  @Fields.string({ dbName: 'citizen_social_status', allowNull: true })
  citizenSocialStatus: string | null = null

  /** Whether the appeal is a first or a repeated one: «Первинне», «Повторне», «Дублетне»… */
  @Fields.string({ dbName: 'repeat_mark', allowNull: true })
  repeatMark: string | null = null

  @Fields.string({ dbName: 'file_content_type', allowNull: true })
  fileContentType: string | null = null

  @Fields.integer({ dbName: 'file_size', allowNull: true })
  fileSize: number | null = null

  @Fields.string({ dbName: 'file_md5', allowNull: true })
  fileMd5: string | null = null

  @Fields.integer({ dbName: 'file_revision', allowNull: true })
  fileRevision: number | null = null

  /** Whether the main document's content is stored. */
  @Fields.boolean({
    sqlExpression: () => 'exists (select 1 from files f where f.md5 = appeals.file_md5)',
  })
  scanStored = false
}
