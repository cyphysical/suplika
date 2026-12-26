import { BackendMethod } from 'remult'

/** What the controller needs from the server. The server's QuestionImporter implements it. */
export interface QuestionsApi {
  refresh(maxAgeSeconds?: number): Promise<{ groups: number; questions: number }>
}

/** Keeps Suplika's copy of DocNet's classifier of appeals' questions: groups and questions. Runs on the server. */
export class QuestionsController {
  /** Set by the server before it serves requests. */
  static importer: QuestionsApi | undefined

  /**
   * Reads the classifier from DocNet again and makes Suplika's copy equal it: new entries are added, changed ones
   * updated, and those DocNet no longer has are removed. Returns how many groups and questions there now are.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'questions' })
  static async refresh(maxAgeSeconds?: number): Promise<{ groups: number; questions: number }> {
    if (QuestionsController.importer === undefined) {
      throw new Error('questions: the server has not set QuestionsController.importer')
    }

    return QuestionsController.importer.refresh(maxAgeSeconds)
  }
}
