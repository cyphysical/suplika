/** The server's settings, read from the environment by the entry point and nowhere else. */
export interface Settings {
  docnetBaseUrl: string
  docnetUser: string
  /** Accept the test server's self-signed certificate. */
  docnetInsecure: boolean
  databaseUrl: string
  host: string
  port: number
  /** Appeals per DocNet request. */
  pageSize: number
  /** The assistant's model, Google Gemini; undefined when no key is set, and the chat then answers with previews. */
  assistant: { apiKey: string; model: string } | undefined
  /** The model that reads scans' text, through Google's API for now; undefined when no key is set, and no OCR. */
  ocr: { apiKey: string; model: string } | undefined
}

/**
 * The models when SUPLIKA_OCR_MODEL and SUPLIKA_ASSISTANT_MODEL are not set: Gemma, Google's open-weights model, through
 * Google's API with the same key. It can also run inside the regulator's infrastructure. On 2026-12-24 the
 * mixture-of-experts model answered with a tool call in 13 s and read a scan in 16 s, as fast as gemini-3.5-flash;
 * gemma-4-31b-it took three to five times as long.
 */
export const defaultOcrModel = 'gemma-4-26b-a4b-it'
export const defaultAssistantModel = 'gemma-4-26b-a4b-it'

/** Reads the settings from env, or throws an error naming every missing or invalid one. */
export function readSettings(env: Record<string, string | undefined>): Settings {
  const problems: string[] = []
  const required = (name: string) => {
    const v = env[name] ?? ''
    if (v === '') problems.push(`${name} is not set`)
    return v
  }

  const int = (name: string, min: number) => {
    const raw = env[name] ?? ''
    if (raw === '') {
      problems.push(`${name} is not set`)
      return 0
    }

    const n = Number(raw)
    if (!Number.isInteger(n) || n < min) problems.push(`${name} must be an integer of at least ${min}, got ${raw}`)
    return n
  }

  const docnetBaseUrl = required('DOCNET_BASE_URL')
  const docnetUser = required('DOCNET_USER')
  const databaseUrl = required('SUPLIKA_DATABASE_URL')
  const addr = required('SUPLIKA_ADDR')
  const pageSize = int('SUPLIKA_PAGE_SIZE', 1)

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
    pageSize,
    assistant:
      (env.GEMINI_API_KEY ?? '') === ''
        ? undefined
        : { apiKey: env.GEMINI_API_KEY!, model: env.SUPLIKA_ASSISTANT_MODEL || defaultAssistantModel },
    ocr:
      (env.GEMINI_API_KEY ?? '') === ''
        ? undefined
        : { apiKey: env.GEMINI_API_KEY!, model: env.SUPLIKA_OCR_MODEL || defaultOcrModel },
  }
}

/** Whether host is a loopback address, which only this machine can reach. */
export function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host)
}
