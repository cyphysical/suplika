import { BackendMethod } from 'remult'

/**
 * A request to a provider as a letter: the parts the page edits and the PDF shows. The letterhead and the date and
 * number lines are the department's form and not edited; DocNet adds the registration mark.
 */
export interface RequestLetter {
  /** The addressee, the provider's short name. */
  addressee: string
  /** The letter's paragraphs, separated by blank lines. */
  body: string
  /** The attachment line, such as «Додаток: на 2 арк. в 1 прим.»; empty for none. */
  annex: string
  /** The signer's position, as many lines as it takes. */
  signerPosition: string
  /** The signer's name, as «Ім'я ПРІЗВИЩЕ». */
  signerName: string
  /** The executor's line at the bottom: name and phone. */
  executor: string
}

/** What the controller needs from the server. The server's ProviderRequests implements it. */
export interface ProvidersApi {
  refresh(maxAgeSeconds?: number): Promise<{ providers: number }>
  search(text: string): Promise<{ id: string; name: string; edrpou: string | null; requestCount: number }[]>
  draft(appealId: string, providerId?: string): Promise<RequestLetter>
}

/** Providers and requests to them. The methods run on the server. */
export class ProvidersController {
  /** Set by the server before it serves requests. */
  static api: ProvidersApi | undefined

  /**
   * Reads the providers the department has sent requests to from DocNet, with how many, into Suplika. With
   * maxAgeSeconds, does nothing if it read them less long ago than that, as a page does when it opens.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'providers' })
  static async refresh(maxAgeSeconds?: number): Promise<{ providers: number }> {
    return api().refresh(maxAgeSeconds)
  }

  /** Finds organizations in DocNet's directory by part of the name or by ЄДРПОУ code, and stores them in Suplika. */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'providers' })
  static async search(
    text: string,
  ): Promise<{ id: string; name: string; edrpou: string | null; requestCount: number }[]> {
    return api().search(text)
  }

  /** The department's standard request about an appeal, filled from it, to the provider if given. */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'providers' })
  static async draft(appealId: string, providerId?: string): Promise<RequestLetter> {
    return api().draft(appealId, providerId)
  }
}

function api(): ProvidersApi {
  if (ProvidersController.api === undefined) {
    throw new Error('providers: the server has not set ProvidersController.api')
  }

  return ProvidersController.api
}
