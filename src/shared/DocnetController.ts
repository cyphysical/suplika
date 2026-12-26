import { BackendMethod } from 'remult'
import type { RequestLetter } from './ProvidersController.js'

/** What the controller needs from the server. The server's DocnetActions implements it. */
export interface DocnetWritesApi {
  plan(
    planId: string,
    appealId: string,
    change: { kind: 'registration' } | { kind: 'request' } | { kind: 'citizen' },
  ): Promise<void>
  setCitizen(
    planId: string,
    appealId: string,
    c: { citizenId: string },
  ): Promise<{ repeatMark?: string; previousAppeal?: string }>
  register(planId: string, appealId: string): Promise<{ regNumber?: string; state: string }>
  createRequest(
    planId: string,
    appealId: string,
    providerId: string,
    letter: RequestLetter,
  ): Promise<{ draftNumber?: string; sentBy: 'govUA' | 'MAIL' }>
}

/**
 * Changes in DocNet made from Suplika's screens, through the same planned writes the assistant uses: a screen plans the
 * change when it shows it for confirmation, and the change refuses to overwrite anything DocNet changed since. The
 * methods run on the server.
 */
export class DocnetController {
  /** Set by the server when it may write to DocNet (SUPLIKA_DOCNET_WRITES). */
  static actions: DocnetWritesApi | undefined

  /**
   * Plans registering the appeal under planId, a new ID the screen makes: refreshes the appeal from DocNet, so the
   * screen can show what will be registered, and records it.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'docnet' })
  static async planRegistration(planId: string, appealId: string): Promise<void> {
    return actions().plan(planId, appealId, { kind: 'registration' })
  }

  /**
   * Plans creating a request to a provider about the appeal under planId, a new ID the screen makes, when it asks for
   * confirmation: records the appeal's state and the outgoing documents about it.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'docnet' })
  static async planRequest(planId: string, appealId: string): Promise<void> {
    return actions().plan(planId, appealId, { kind: 'request' })
  }

  /**
   * Creates the request in DocNet as planned: the letter as PDF in an unsigned outgoing document addressed to the
   * provider, for the executor to send for signing in DocNet. Returns the draft's number and how it will be sent.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'docnet' })
  static async createRequest(
    planId: string,
    appealId: string,
    providerId: string,
    letter: RequestLetter,
  ): Promise<{ draftNumber?: string; sentBy: 'govUA' | 'MAIL' }> {
    return actions().createRequest(planId, appealId, providerId, letter)
  }

  /**
   * Plans changing the appeal's citizen under planId, a new ID the screen makes, when a citizen is picked: refreshes
   * the appeal from DocNet and records the citizen DocNet links it to now.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'docnet' })
  static async planCitizen(planId: string, appealId: string): Promise<void> {
    return actions().plan(planId, appealId, { kind: 'citizen' })
  }

  /**
   * Links the citizen to the appeal in DocNet as planned, as DocNet's card does when a citizen is picked: their
   * details are copied from the register, and DocNet's rules set the repeat mark. Returns that mark and the previous
   * appeal, if any.
   */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'docnet' })
  static async setCitizen(
    planId: string,
    appealId: string,
    citizenId: string,
  ): Promise<{ repeatMark?: string; previousAppeal?: string }> {
    return actions().setCitizen(planId, appealId, { citizenId })
  }

  /** Registers the appeal in DocNet as planned, and returns the number and state DocNet gave it. */
  @BackendMethod({ allowed: true, transactional: false, apiPrefix: 'docnet' })
  static async register(planId: string, appealId: string): Promise<{ regNumber?: string; state: string }> {
    return actions().register(planId, appealId)
  }
}

function actions(): DocnetWritesApi {
  if (DocnetController.actions === undefined) {
    throw new Error('Запис у DocNet вимкнено на цьому сервері (SUPLIKA_DOCNET_WRITES)')
  }
  return DocnetController.actions
}
