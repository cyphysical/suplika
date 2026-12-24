/** How much of an unrecognised body goes into an error message. */
const maxMessage = 500

/**
 * A failure reported by the server: a non-2xx response, a body with `"success": false`, or a body that is not a UBQL
 * result. Requests refused for lack of rights are an {@link AccessDeniedError}, and missing documents a
 * {@link NotFoundError}; both are subclasses, so `instanceof UnityBaseError` matches them too.
 */
export class UnityBaseError extends Error {
  /** The HTTP status code of the response. */
  readonly status: number
  /** The server's error message, or the start of the body when there is none. */
  readonly serverMessage: string

  constructor(status: number, serverMessage: string, options?: ErrorOptions) {
    super(serverMessage === '' ? `unitybase: HTTP ${status}` : `unitybase: HTTP ${status}: ${serverMessage}`, options)
    this.name = new.target.name
    this.status = status
    this.serverMessage = serverMessage
  }
}

/** A request the server refused for lack of rights: HTTP 403, or a message saying "Access deny". */
export class AccessDeniedError extends UnityBaseError {}

/** A document the server does not have (HTTP 404). */
export class NotFoundError extends UnityBaseError {}

/** Content that does not match its file metadata, from {@link verifyFile}. */
export class IntegrityError extends Error {
  constructor(message: string) {
    super(`unitybase: file does not match its metadata: ${message}`)
    this.name = 'IntegrityError'
  }
}

/** Builds the error for a response, taking `errMsg` from a UnityBase error body when there is one. */
export function errorFromResponse(status: number, body: string): UnityBaseError {
  let message = ''
  try {
    const parsed: unknown = JSON.parse(body)
    if (parsed !== null && typeof parsed === 'object' && 'errMsg' in parsed && typeof parsed.errMsg === 'string') {
      message = parsed.errMsg
    }
  } catch {
    // Not JSON: use the body itself below.
  }

  if (message === '') {
    message = body.trim()
    if (message.length > maxMessage) {
      message = message.slice(0, maxMessage) + '…'
    }
  }

  return newError(status, message)
}

/** Returns the most specific error class for the status and message. */
export function newError(status: number, message: string): UnityBaseError {
  if (status === 403 || message.includes('Access deny')) {
    return new AccessDeniedError(status, message)
  }

  if (status === 404) {
    return new NotFoundError(status, message)
  }

  return new UnityBaseError(status, message)
}
