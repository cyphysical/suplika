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
}
