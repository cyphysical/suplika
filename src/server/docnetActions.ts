import {
  citizenLinkAttrs,
  classificationAttrs,
  registrationAttrs,
  DocnetWriteError,
  type DocnetWriter,
  type ExecRole,
  type Expected,
  type ExpectedRequests,
  type ExpectedResolutions,
} from '../docnet/docnetWriter.js'
import type { RequestLetter } from '../shared/ProvidersController.js'
import { pageCount } from './providerRequests.js'
import type { Importer } from './importer.js'
import type { Store } from './store.js'

/** A draft resolution as the assistant writes it, with Suplika's IDs. */
export interface ResolutionRequest {
  text: string
  /** A day as YYYY-MM-DD. */
  executionTerm: string
  executors: { executorId: string; role: ExecRole; responsible: boolean }[]
}

/** The kinds of change an action makes, each with what its plan records. */
export type PlannedChange =
  | { kind: 'resolution' }
  | { kind: 'classification'; summary?: string }
  | { kind: 'citizen' }
  | { kind: 'registration' }
  | { kind: 'request' }

/**
 * Changes made in DocNet on a person's confirmation, never in Suplika's own records: Suplika only shows what it reads
 * back. Each change is planned when it is proposed: the appeal is refreshed from DocNet and what DocNet holds in the
 * fields the change will set is stored. Confirmed, the change writes only if DocNet still holds that, then refreshes
 * the appeal from DocNet; if not, it refuses and refreshes, so the person sees what changed.
 */
export class DocnetActions {
  readonly #writer: DocnetWriter
  readonly #store: Store
  readonly #importer: Importer
  readonly #log: (message: string) => void
  readonly #render: (letter: RequestLetter) => Promise<Buffer>

  /** render makes a request's letter into the PDF that goes to DocNet. */
  constructor(
    writer: DocnetWriter,
    store: Store,
    importer: Importer,
    log: (message: string) => void,
    render: (letter: RequestLetter) => Promise<Buffer>,
  ) {
    this.#writer = writer
    this.#store = store
    this.#importer = importer
    this.#log = log
    this.#render = render
  }

  /**
   * Plans a change to the appeal under planId, unless it is already planned: refreshes the appeal from DocNet, so the
   * proposal shows what DocNet holds now, and stores what the change expects DocNet to still hold when confirmed.
   */
  async plan(planId: string, appealId: string, change: PlannedChange): Promise<void> {
    if (await this.#store.plan(planId)) return
    const docnetAppeal = await this.#docnetAppeal(appealId)
    await this.#importer.refresh([appealId])
    const expected: Expected | ExpectedResolutions | ExpectedRequests =
      change.kind === 'resolution'
        ? await this.#writer.resolutionsSnapshot(docnetAppeal)
        : change.kind === 'request'
          ? await this.#writer.requestsSnapshot(docnetAppeal)
          : await this.#writer.snapshot(
              docnetAppeal,
              change.kind === 'classification'
                ? classificationAttrs(change)
                : change.kind === 'citizen'
                  ? citizenLinkAttrs
                  : registrationAttrs,
            )
    await this.#store.savePlan(planId, appealId, expected as Record<string, unknown>)
  }

  /**
   * Creates an unsigned draft resolution on the appeal in DocNet as planned under planId, and refreshes the appeal, so
   * Suplika shows it as DocNet's «Проєкт». Throws a DocnetWriteError naming what is wrong.
   */
  async createDraftResolution(
    planId: string,
    appealId: string,
    r: ResolutionRequest,
  ): Promise<{ resolutionId: number; responsibleSet: boolean }> {
    const expected = await this.#planned(planId, appealId)
    const docnetAppeal = await this.#docnetAppeal(appealId)
    const responsible = r.executors.filter((x) => x.responsible)
    if (responsible.length !== 1) throw new DocnetWriteError('Відповідальним має бути рівно один виконавець')

    const executors = await Promise.all(
      r.executors.map(async (x) => {
        const employeeId = await this.#store.executorDocnetId(x.executorId)
        if (employeeId === undefined) throw new DocnetWriteError(`Виконавця ${x.executorId} не знайдено в Супліці`)
        return { employeeId, role: x.role, responsible: x.responsible }
      }),
    )

    const made = await this.#refreshing(appealId, () =>
      this.#writer.createDraft(
        { appealId: docnetAppeal, text: r.text, executionTerm: r.executionTerm, executors },
        expected as unknown as ExpectedResolutions,
      ),
    )
    this.#log(`docnet: created draft resolution ${made.resolutionId} on appeal ${docnetAppeal}`)
    return made
  }

  /**
   * Sets the appeal's group of questions, main question and, if given, «Короткий зміст» in DocNet as planned under
   * planId, and refreshes the appeal. Throws a DocnetWriteError naming what is wrong.
   */
  async setClassification(
    planId: string,
    appealId: string,
    c: { groupCode: string; questionCode: string; summary?: string },
  ): Promise<void> {
    const expected = await this.#planned(planId, appealId)
    const docnetAppeal = await this.#docnetAppeal(appealId)
    await this.#refreshing(appealId, () => this.#writer.setClassification({ appealId: docnetAppeal, ...c }, expected))
    this.#log(`docnet: set classification ${c.groupCode}/${c.questionCode} on appeal ${docnetAppeal}`)
  }

  /**
   * Links the citizen to the appeal in DocNet as planned under planId, as DocNet's card does when a citizen is picked,
   * and refreshes the appeal. Returns the repeat mark and previous appeal DocNet's rules gave it, if any. Throws a
   * DocnetWriteError naming what is wrong.
   */
  async setCitizen(
    planId: string,
    appealId: string,
    c: { citizenId: string; categoryCode?: string; socialStatusCode?: string },
  ): Promise<{ repeatMark?: string; previousAppeal?: string }> {
    const expected = await this.#planned(planId, appealId)
    const docnetAppeal = await this.#docnetAppeal(appealId)
    const personId = await this.#store.citizenDocnetId(c.citizenId)
    if (personId === undefined) throw new DocnetWriteError('Громадянина не знайдено в Супліці')
    const repeat = await this.#refreshing(appealId, () =>
      this.#writer.setCitizen(
        { appealId: docnetAppeal, personId, categoryCode: c.categoryCode, socialStatusCode: c.socialStatusCode },
        expected,
      ),
    )
    this.#log(`docnet: linked citizen ${personId} to appeal ${docnetAppeal}`)
    return repeat
  }

  /**
   * Registers the appeal in DocNet as planned under planId and refreshes it. Returns the number and state DocNet gave
   * it. Throws a DocnetWriteError naming what is wrong.
   */
  async register(planId: string, appealId: string): Promise<{ regNumber?: string; state: string }> {
    const expected = await this.#planned(planId, appealId)
    const docnetAppeal = await this.#docnetAppeal(appealId)
    const done = await this.#refreshing(appealId, () => this.#writer.register(docnetAppeal, expected))
    this.#log(`docnet: registered appeal ${docnetAppeal} as ${done.regNumber ?? '(no number)'}`)
    return done
  }

  /**
   * Creates the request to the provider about the appeal in DocNet as planned under planId: the letter, rendered here as
   * PDF, becomes an unsigned outgoing document for the executor to send for signing in DocNet. Returns the draft's
   * number and how DocNet will send it. Throws a DocnetWriteError naming what is wrong.
   */
  async createRequest(
    planId: string,
    appealId: string,
    providerId: string,
    letter: RequestLetter,
  ): Promise<{ draftNumber?: string; sentBy: 'govUA' | 'MAIL' }> {
    const expected = (await this.#planned(planId, appealId)) as unknown as ExpectedRequests
    const docnetAppeal = await this.#docnetAppeal(appealId)
    const provider = await this.#store.providerDocnetId(providerId)
    if (provider === undefined) throw new DocnetWriteError('Постачальника не знайдено в Супліці')
    const appeal = await this.#store.appeal(appealId)
    if (!appeal?.executorId) throw new DocnetWriteError('У звернення немає виконавця, від якого був би запит')
    const executor = await this.#store.executorDocnetId(appeal.executorId)
    if (executor === undefined) throw new DocnetWriteError('Виконавця звернення не знайдено в Супліці')
    if (!letter.addressee.trim() || !letter.body.trim()) throw new DocnetWriteError('У листі немає адресата чи тексту')

    const pdf = await this.#render(letter)
    const number = appeal.regNumber ?? ''
    const made = await this.#refreshing(appealId, () =>
      this.#writer.createRequest(
        {
          appealId: docnetAppeal,
          providerId: provider,
          executorId: executor,
          pdf,
          fileName: `Запит ${number}.pdf`.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' '),
          note: `запит ${number}`.trim(),
          pages: pageCount('application/pdf', pdf),
        },
        expected,
      ),
    )
    this.#log(`docnet: created request ${made.draftNumber ?? '(no number)'} on appeal ${docnetAppeal}`)
    return made
  }

  async #docnetAppeal(appealId: string): Promise<number> {
    const [docnetAppeal] = await this.#store.appealDocnetIds([appealId])
    if (docnetAppeal === undefined) throw new DocnetWriteError('Звернення не знайдено в Супліці')
    return docnetAppeal
  }

  /** What the plan under planId expects DocNet to hold; the plan must be for this appeal. */
  async #planned(planId: string, appealId: string): Promise<Expected> {
    const plan = await this.#store.plan(planId)
    if (plan === undefined || plan.appealId !== appealId) {
      throw new DocnetWriteError('Цю зміну не було сплановано: запропонуйте її ще раз')
    }
    return plan.expected
  }

  /**
   * Runs the write and then refreshes the appeal from DocNet whatever happened, so Suplika shows what DocNet holds now:
   * the change, or what someone else changed when the write was refused.
   */
  async #refreshing<T>(appealId: string, write: () => Promise<T>): Promise<T> {
    try {
      return await write()
    } finally {
      await this.#importer.refresh([appealId]).catch(() => {})
    }
  }
}
