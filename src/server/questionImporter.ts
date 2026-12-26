import { Remult, type DataProvider } from 'remult'
import type { Question as DocnetQuestion, QuestionGroup as DocnetQuestionGroup } from '../docnet/index.js'
import { Question, QuestionGroup } from '../shared/Question.js'
import type { QuestionsApi } from '../shared/QuestionsController.js'

/** What the question import reads from DocNet. The DocNet client satisfies it. */
export interface QuestionSource {
  listQuestions(signal?: AbortSignal): Promise<{ groups: DocnetQuestionGroup[]; questions: DocnetQuestion[] }>
}

/**
 * Copies DocNet's classifier of appeals' questions into Suplika whole, since it is small (tens of entries): a refresh
 * makes Suplika's copy equal DocNet's, keeping the Suplika IDs of entries it already had.
 */
export class QuestionImporter implements QuestionsApi {
  readonly #src: QuestionSource
  readonly #db: DataProvider
  readonly #log: (message: string) => void

  constructor(src: QuestionSource, db: DataProvider, o: { log: (message: string) => void }) {
    this.#src = src
    this.#db = db
    this.#log = o.log
  }

  async refresh(): Promise<{ groups: number; questions: number }> {
    const { groups, questions } = await this.#src.listQuestions()
    // DocNet answers an empty list, not an error, when the account lost access; that must not empty Suplika's copy.
    if (groups.length === 0 || questions.length === 0) {
      throw new Error(
        `DocNet returned ${groups.length} question groups and ${questions.length} questions; Suplika's copy is kept`,
      )
    }
    await this.#db.transaction(async (tx) => {
      const remult = new Remult(tx)
      const groupRepo = remult.repo(QuestionGroup)
      const questionRepo = remult.repo(Question)

      await groupRepo.upsert(groups.map((g) => ({ where: { docnetId: g.id }, set: { code: g.code, name: g.name } })))
      await groupRepo.deleteMany({ where: { docnetId: { $nin: groups.map((g) => g.id) } } })
      const groupIds = new Map((await groupRepo.find()).map((g) => [g.docnetId, g.id]))

      await questionRepo.upsert(
        questions.map((q) => ({
          where: { docnetId: q.id },
          set: {
            code: q.code,
            name: q.name,
            groupId: (q.groupId !== undefined && groupIds.get(q.groupId)) || null,
            subtopics: subtopicLines(q.subtopics),
          },
        })),
      )
      await questionRepo.deleteMany({ where: { docnetId: { $nin: questions.map((q) => q.id) } } })
    })
    this.#log(`questions: ${groups.length} question groups, ${questions.length} questions`)

    return { groups: groups.length, questions: questions.length }
  }
}

/** DocNet's subtopics text with each subtopic on its own line and no blank lines. */
export function subtopicLines(text: string | undefined): string {
  return (text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')
}
