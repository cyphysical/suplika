import { errorFromResponse } from './errors.js'
import { Repository } from './repository.js'

/** Everything a connection needs. All fields are required. */
export interface ConnConfig {
  /** The server's root URL, for example "https://docnet.example:8443". */
  baseUrl: string
  /** The login sent in the UBIP authorization header. */
  user: string
  /** Sends every request. TLS, timeouts and proxies are configured on it, for example through an undici dispatcher. */
  fetch: typeof fetch
}

/** A connection to a UnityBase server, such as Megapolis.DocNet. It holds no session. */
export class Conn {
  readonly baseUrl: string
  readonly user: string
  readonly fetch: typeof fetch

  /** Throws an error naming the first missing setting. */
  constructor(config: ConnConfig) {
    if (!config.baseUrl) {
      throw new Error('unitybase: ConnConfig.baseUrl is required')
    }

    if (!config.user) {
      throw new Error('unitybase: ConnConfig.user is required')
    }

    if (typeof config.fetch !== 'function') {
      throw new Error('unitybase: ConnConfig.fetch is required')
    }

    this.baseUrl = config.baseUrl.replace(/\/+$/, '')
    this.user = config.user
    this.fetch = config.fetch
  }

  /** The Authorization header every request carries. */
  get authorization(): string {
    return `UBIP ${this.user}`
  }

  /** Starts a select on entity. */
  repository(entity: string): Repository {
    return new Repository(this, entity)
  }

  /**
   * Calls one method on the server, such as an insert or one of DocNet's own methods, and returns its result: the
   * request item as the server echoes it, with resultData when the method returns rows. It changes data on the server
   * whenever the method does; callers decide when that may happen.
   */
  async run(item: Record<string, unknown>, signal?: AbortSignal): Promise<RunResult> {
    const resp = await this.fetch(`${this.baseUrl}/ubql`, {
      method: 'POST',
      headers: { Authorization: this.authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify([item]),
      signal,
    })
    const text = await resp.text()
    if (!resp.ok || !text.trim().startsWith('[')) {
      throw errorFromResponse(resp.status, text)
    }

    const results: unknown = JSON.parse(text)
    if (!Array.isArray(results) || results.length !== 1) {
      throw errorFromResponse(resp.status, text)
    }

    return results[0] as RunResult
  }
}

/** What a method call returns. */
export interface RunResult {
  resultData?: { fields?: string[]; data?: unknown[][] }
  [key: string]: unknown
}
