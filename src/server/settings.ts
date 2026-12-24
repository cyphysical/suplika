/** The server's settings, read from the environment by the entry point and nowhere else. */
export interface Settings {
  docnetBaseUrl: string
  docnetUser: string
  /** Accept the test server's self-signed certificate. */
  docnetInsecure: boolean
  databaseUrl: string
  host: string
  port: number
  syncPageSize: number
  syncLookbackDays: number
  syncOverlapSeconds: number
}

/** The look-back of the first sync into an empty store when SUPLIKA_SYNC_LOOKBACK_DAYS is not set: a month. */
export const defaultLookbackDays = 30

/** How far before the newest stored appeal a sync re-reads when SUPLIKA_SYNC_OVERLAP_SECONDS is not set. */
export const defaultOverlapSeconds = 300

/** Reads the settings from env, or throws an error naming every missing or invalid one. */
export function readSettings(env: Record<string, string | undefined>): Settings {
  const problems: string[] = []
  const required = (name: string) => {
    const v = env[name] ?? ''
    if (v === '') problems.push(`${name} is not set`)
    return v
  }

  const int = (name: string, fallback: number | undefined, min: number) => {
    const raw = env[name] ?? ''
    if (raw === '') {
      if (fallback === undefined) problems.push(`${name} is not set`)
      return fallback ?? 0
    }

    const n = Number(raw)
    if (!Number.isInteger(n) || n < min) problems.push(`${name} must be an integer of at least ${min}, got ${raw}`)
    return n
  }

  const docnetBaseUrl = required('DOCNET_BASE_URL')
  const docnetUser = required('DOCNET_USER')
  const databaseUrl = required('SUPLIKA_DATABASE_URL')
  const addr = required('SUPLIKA_ADDR')
  const syncPageSize = int('SUPLIKA_SYNC_PAGE_SIZE', undefined, 1)
  const syncLookbackDays = int('SUPLIKA_SYNC_LOOKBACK_DAYS', defaultLookbackDays, 1)
  const syncOverlapSeconds = int('SUPLIKA_SYNC_OVERLAP_SECONDS', defaultOverlapSeconds, 0)

  const colon = addr.lastIndexOf(':')
  const host = colon > 0 ? addr.slice(0, colon).replace(/^\[|\]$/g, '') : ''
  const port = colon > 0 ? Number(addr.slice(colon + 1)) : NaN
  if (addr !== '' && (host === '' || !Number.isInteger(port) || port < 1 || port > 65535)) {
    problems.push(`SUPLIKA_ADDR must be host:port, such as 127.0.0.1:8080, got ${addr}`)
  }

  if (problems.length > 0) {
    throw new Error(`settings: ${problems.join('; ')}`)
  }

  return {
    docnetBaseUrl,
    docnetUser,
    docnetInsecure: ['1', 'true'].includes(env.DOCNET_INSECURE ?? ''),
    databaseUrl,
    host,
    port,
    syncPageSize,
    syncLookbackDays,
    syncOverlapSeconds,
  }
}

/** Whether host is a loopback address, which only this machine can reach. */
export function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host)
}
