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

  #refreshedAt = 0
  #last = { groups: 0, questions: 0 }

  /**
   * Reads the classifier from DocNet and replaces Suplika's copy. With maxAgeSeconds, does nothing if it was read
   * less long ago than that, as a page does when it opens.
   */
  async refresh(maxAgeSeconds?: number): Promise<{ groups: number; questions: number }> {
    if (maxAgeSeconds && Date.now() - this.#refreshedAt < maxAgeSeconds * 1000) return this.#last
    // Pages opened at once each ask for a refresh: they share the one running instead of storing the classifier twice.
    this.#running ??= this.#refresh().finally(() => (this.#running = undefined))
    return this.#running
  }

  #running: Promise<{ groups: number; questions: number }> | undefined

  async #refresh(): Promise<{ groups: number; questions: number }> {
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

    this.#refreshedAt = Date.now()
    this.#last = { groups: groups.length, questions: questions.length }
    return this.#last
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
