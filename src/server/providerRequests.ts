import { Remult, type DataProvider } from 'remult'
import type { Provider as DocnetProvider } from '../docnet/index.js'
import { Executor } from '../shared/Executor.js'
import { Provider } from '../shared/Provider.js'
import type { ProvidersApi, RequestLetter } from '../shared/ProvidersController.js'
import { scanRequest, type Scans } from './scans.js'
import type { Store } from './store.js'

/** What providers are read from in DocNet. The DocNet client satisfies it. */
export interface ProviderSource {
  listProviders(signal?: AbortSignal): Promise<{ provider: DocnetProvider; requests: number }[]>
  searchProviders(text: string, limit: number, signal?: AbortSignal): Promise<DocnetProvider[]>
}

/**
 * The reply term a request gives a provider: 14 calendar days from the day it is drafted, as the department's requests
 * do (docs/process.md, step 4); the page lets the executor change it.
 */
const replyDays = 14

/**
 * A name as a letter's signature has it, «Ім'я ПРІЗВИЩЕ», from DocNet's full name, surname first: «Прізвище Ім'я По
 * батькові» or «Прізвище Ім'я»; any other shape as it is.
 */
export function signatureName(fullName: string): string {
  const words = fullName.trim().split(/\s+/)
  const [surname, name] = words
  return surname && name && words.length <= 3 ? `${name} ${surname.toLocaleUpperCase('uk')}` : fullName.trim()
}

/** The signer's position in the department's requests. */
const signerPosition = 'Начальник Відділу по роботі\nзі зверненнями громадян НКЕК'

/** A date as the department's letters write it, DD.MM.YYYY, in Kyiv. */
function letterDate(d: Date): string {
  return d.toLocaleDateString('uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', year: 'numeric' })
}

/**
 * The department's standard request text (two sent requests, 2026-12-26), filled from the appeal. Its second paragraph
 * says «з порушених у зверненні питань», where the template has the typo «питання».
 */
export function requestBody(a: { citizen: string; regNumber: string; regDate: string; replyBy: string }): string {
  return [
    'До Національної комісії, що здійснює державне регулювання у сферах електронних комунікацій, радіочастотного ' +
      'спектра та надання послуг поштового зв’язку (далі - НКЕК) надійшло на розгляд звернення, автор – ' +
      `${a.citizen} (вх. НКЕК № ${a.regNumber} від ${a.regDate}).`,
    'З метою розгляду звернення та враховуючи пункт 2 частини першої статті 9 Закону України «Про електронні ' +
      'комунікації» вимагаємо надати до НКЕК інформацію з порушених у зверненні питань у термін до ' +
      `${a.replyBy}.`,
    'Закон України „Про доступ до публічної інформації”, відповідно до статті 2, не поширюється, зокрема, на ' +
      'відносини у сфері звернень громадян, які регулюються спеціальним законом. Якщо надана вами інформація не ' +
      'підлягає розголошенню або ваш лист не підлягає передачі третім особам, просимо про це зазначити.',
  ].join('\n\n')
}

/** The pages of a PDF, counted by its page objects; 1 for anything else. */
export function pageCount(contentType: string, content: Buffer): number {
  if (contentType !== 'application/pdf') return 1
  return content.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g)?.length || 1
}

/**
 * Providers, copied from DocNet's directory, and the department's standard request to one about an appeal. Holds those
 * the department has written to, with how often, and those a search found.
 */
export class ProviderRequests implements ProvidersApi {
  readonly #src: ProviderSource
  readonly #db: DataProvider
  readonly #store: Store
  readonly #scans: Scans
  readonly #log: (message: string) => void
  #refreshedAt = 0
  #count = 0

  constructor(src: ProviderSource, db: DataProvider, store: Store, scans: Scans, log: (message: string) => void) {
    this.#src = src
    this.#db = db
    this.#store = store
    this.#scans = scans
    this.#log = log
  }

  async refresh(maxAgeSeconds?: number): Promise<{ providers: number }> {
    if (maxAgeSeconds && Date.now() - this.#refreshedAt < maxAgeSeconds * 1000) return { providers: this.#count }
    // Pages opened at once each ask for a refresh: they share the one running instead of storing providers twice.
    this.#running ??= this.#refresh().finally(() => (this.#running = undefined))
    return this.#running
  }

  #running: Promise<{ providers: number }> | undefined

  async #refresh(): Promise<{ providers: number }> {
    const listed = await this.#src.listProviders()
    // DocNet answers an empty list, not an error, when the account lost access; that must not reset the counts.
    if (listed.length === 0) throw new Error("DocNet returned no providers; Suplika's copy is kept")
    await this.#save(listed)
    this.#refreshedAt = Date.now()
    this.#count = listed.length
    this.#log(`providers: refreshed ${listed.length}`)
    return { providers: listed.length }
  }

  async search(text: string): Promise<{ id: string; name: string; edrpou: string | null; requestCount: number }[]> {
    const q = text.replace(/[%_]/g, ' ').trim().replace(/\s+/g, ' ')
    if (q.length < 2) throw new Error('Потрібно щонайменше 2 символи назви або код ЄДРПОУ')
    const found = await this.#src.searchProviders(q, 30)
    const repo = new Remult(this.#db).repo(Provider)
    // Counts already known stay; a provider new to Suplika has none until the next refresh.
    const known = new Map(
      (await repo.find({ where: { docnetId: { $in: found.map((p) => p.id) } } })).map((p) => [p.docnetId, p]),
    )
    await this.#save(found.map((p) => ({ provider: p, requests: known.get(p.id)?.requestCount ?? 0 })))
    const saved = await repo.find({ where: { docnetId: { $in: found.map((p) => p.id) } } })
    return saved.map((p) => ({ id: p.id, name: p.name, edrpou: p.edrpou, requestCount: p.requestCount }))
  }

  async draft(appealId: string, providerId?: string): Promise<RequestLetter> {
    const r = new Remult(this.#db)
    const appeal = await this.#store.appeal(appealId)
    if (appeal === undefined) throw new Error('Звернення не знайдено')
    const provider = providerId ? await r.repo(Provider).findId(providerId) : undefined
    const executor = appeal.executorId ? await r.repo(Executor).findId(appeal.executorId) : undefined

    let sheets = 1
    const scan = scanRequest(appeal)
    if (scan) {
      try {
        const file = await this.#scans.scan(scan)
        sheets = pageCount(file.contentType, file.content)
      } catch (err) {
        this.#log(`providers: no scan to count the pages of: ${(err as Error).message}`)
      }
    }

    const replyBy = new Date()
    replyBy.setDate(replyBy.getDate() + replyDays)
    return {
      addressee: provider?.name ?? '',
      body: requestBody({
        citizen: appeal.citizenName ?? '…',
        regNumber: appeal.regNumber ?? '…',
        regDate: appeal.regDate ? letterDate(appeal.regDate) : '…',
        replyBy: letterDate(replyBy),
      }),
      annex: scan ? `Додаток: на ${sheets} арк. в 1 прим.` : '',
      signerPosition,
      // The appeal's executor signs by default, as the executor prepares and sends the request.
      signerName: executor ? signatureName(executor.fullName) : '',
      executor: executor?.shortName || appeal.executorName || '',
    }
  }

  /** Stores providers as DocNet has them, with their request counts, keeping Suplika's IDs. */
  async #save(providers: { provider: DocnetProvider; requests: number }[]): Promise<void> {
    if (providers.length === 0) return
    const importedAt = new Date()
    await new Remult(this.#db).repo(Provider).upsert(
      providers.map(({ provider: p, requests }) => ({
        where: { docnetId: p.id },
        set: {
          name: p.name,
          fullName: p.fullName ?? null,
          edrpou: p.edrpou ?? null,
          address: p.address ?? null,
          requestCount: requests,
          importedAt,
        },
      })),
    )
  }
}
