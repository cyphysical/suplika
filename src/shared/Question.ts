import { Entity, Fields } from 'remult'
import { v7 as uuidv7 } from 'uuid'

const bigint = { fieldTypeInDb: 'bigint', fromDb: (v: string | number) => Number(v) }

/**
 * A group of questions, the top level of the classifier of citizens' appeals («Група питань»), copied from DocNet
 * (doc_themegroup). The API serves it read-only; only a refresh from DocNet writes it, on the server.
 */
@Entity<QuestionGroup>('question_groups', {
  allowApiCrud: false,
  allowApiRead: true,
  defaultOrderBy: { code: 'asc' },
})
export class QuestionGroup {
  @Fields.id({ idFactory: () => uuidv7() })
  id = ''

  /** The group's ID in DocNet; it stays on the server. */
  @Fields.number({ dbName: 'docnet_id', includeInApi: false, valueConverter: bigint })
  docnetId = 0

  /** The classifier's code, such as «030». */
  @Fields.string()
  code = ''

  @Fields.string()
  name = ''

  /** How many of the stored questions belong to the group. */
  @Fields.integer({
    dbName: 'question_count',
    sqlExpression: () => '(select count(*) from questions q where q.group_id = question_groups.id)',
  })
  questionCount = 0
}

/**
 * A question within a group, the classifier's second level («Питання»), copied from DocNet (doc_theme): only those
 * DocNet offers for appeals. Its subtopics, the third level, are text in DocNet, one per line; an appeal's «Короткий
 * зміст» starts with the chosen one. Read-only through the API, as QuestionGroup.
 */
@Entity<Question>('questions', {
  allowApiCrud: false,
  allowApiRead: true,
  defaultOrderBy: { code: 'asc' },
})
export class Question {
  @Fields.id({ idFactory: () => uuidv7() })
  id = ''

  /** The question's ID in DocNet; it stays on the server. */
  @Fields.number({ dbName: 'docnet_id', includeInApi: false, valueConverter: bigint })
  docnetId = 0

  /** The classifier's code, such as «0301». DocNet's codes starting with «-» belong to an older edition. */
  @Fields.string()
  code = ''

  @Fields.string()
  name = ''

  /** The group's Suplika ID, if the question has a group. */
  @Fields.string({ dbName: 'group_id', allowNull: true })
  groupId: string | null = null

  /** The group's code and name, for lists. */
  @Fields.string({
    dbName: 'group_name',
    sqlExpression: () => "(select g.code || ' ' || g.name from question_groups g where g.id = questions.group_id)",
  })
  groupName = ''

  /** The subtopics as DocNet holds them, one per line; empty if the question has none. */
  @Fields.string()
  subtopics = ''
}
