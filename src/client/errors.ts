/**
 * The text of anything thrown, for the screen. Remult's client throws plain objects such as
 * { message, httpStatusCode, modelState } rather than Errors, and fetch throws Errors whose cause says why; neither may
 * show up as "[object Object]".
 */
export function errorText(err: unknown): string {
  if (typeof err === 'string') {
    return err
  }

  if (err instanceof Error) {
    const cause = err.cause === undefined ? '' : errorText(err.cause)
    return cause && cause !== err.message ? `${err.message}: ${cause}` : err.message
  }

  if (typeof err === 'object' && err !== null) {
    const o = err as { message?: unknown; modelState?: unknown; httpStatusCode?: unknown }
    // Remult reports a field's problem in modelState, keyed by field.
    const fields =
      typeof o.modelState === 'object' && o.modelState !== null
        ? Object.entries(o.modelState)
            .map(([field, problem]) => `${field}: ${String(problem)}`)
            .join('; ')
        : ''
    const message = typeof o.message === 'string' && o.message !== '' ? o.message : ''
    const status = typeof o.httpStatusCode === 'number' ? `HTTP ${o.httpStatusCode}` : ''
    const text = [message || status, fields].filter(Boolean).join(': ')
    if (text) {
      return text
    }

    try {
      return JSON.stringify(err)
    } catch {
      // Not serialisable: fall through to a generic message.
    }
  }

  return 'невідома помилка'
}
