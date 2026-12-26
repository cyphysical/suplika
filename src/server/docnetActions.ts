import { DocnetWriteError, type DocnetWriter, type ExecRole } from '../docnet/docnetWriter.js'
import type { Importer } from './importer.js'
import type { Store } from './store.js'

/** A draft resolution as the assistant writes it, with Suplika's IDs. */
export interface ResolutionRequest {
  text: string
  /** A day as YYYY-MM-DD. */
  executionTerm: string
  executors: { executorId: string; role: ExecRole; responsible: boolean }[]
}

/**
 * Changes made in DocNet on a person's confirmation, never in Suplika's own records: Suplika only shows what it reads
 * back. Each action writes to DocNet and then refreshes the appeal from it.
 */
export class DocnetActions {
  readonly #writer: DocnetWriter
  readonly #store: Store
  readonly #importer: Importer
  readonly #log: (message: string) => void

  constructor(writer: DocnetWriter, store: Store, importer: Importer, log: (message: string) => void) {
    this.#writer = writer
    this.#store = store
    this.#importer = importer
    this.#log = log
  }

  /**
   * Creates an unsigned draft resolution on the appeal in DocNet and refreshes the appeal, so Suplika shows it as
   * DocNet's «Проєкт». Throws a DocnetWriteError naming what is wrong.
   */
  async createDraftResolution(
    appealId: string,
    r: ResolutionRequest,
  ): Promise<{ resolutionId: number; responsibleSet: boolean }> {
    const [docnetAppeal] = await this.#store.appealDocnetIds([appealId])
    if (docnetAppeal === undefined) throw new DocnetWriteError('Звернення не знайдено в Супліці')
    const responsible = r.executors.filter((x) => x.responsible)
    if (responsible.length !== 1) throw new DocnetWriteError('Відповідальним має бути рівно один виконавець')

    const executors = await Promise.all(
      r.executors.map(async (x) => {
        const employeeId = await this.#store.executorDocnetId(x.executorId)
        if (employeeId === undefined) throw new DocnetWriteError(`Виконавця ${x.executorId} не знайдено в Супліці`)
        return { employeeId, role: x.role, responsible: x.responsible }
      }),
    )

    const made = await this.#writer.createDraft({
      appealId: docnetAppeal,
      text: r.text,
      executionTerm: r.executionTerm,
      executors,
    })
    this.#log(`docnet: created draft resolution ${made.resolutionId} on appeal ${docnetAppeal}`)
    await this.#importer.refresh([appealId])
    return made
  }
  /**
   * Sets the appeal's group of questions, main question and, if given, «Короткий зміст» in DocNet, and refreshes the
   * appeal. Throws a DocnetWriteError naming what is wrong.
   */
  async setClassification(
    appealId: string,
    c: { groupCode: string; questionCode: string; summary?: string },
  ): Promise<void> {
    const [docnetAppeal] = await this.#store.appealDocnetIds([appealId])
    if (docnetAppeal === undefined) throw new DocnetWriteError('Звернення не знайдено в Супліці')
    await this.#writer.setClassification({ appealId: docnetAppeal, ...c })
    this.#log(`docnet: set classification ${c.groupCode}/${c.questionCode} on appeal ${docnetAppeal}`)
    await this.#importer.refresh([appealId])
  }
}
