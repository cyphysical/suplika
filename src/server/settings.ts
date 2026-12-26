/** The server's settings, read from the environment by the entry point and nowhere else. */
export interface Settings {
  docnetBaseUrl: string
  docnetUser: string
  /** Accept the test server's self-signed certificate. */
  docnetInsecure: boolean
  /**
   * Let the assistant offer writes to DocNet, each run only on a person's confirmation in the chat
   * (SUPLIKA_DOCNET_WRITES=allow). Off unless set, so a server pointed at a DocNet that must not change never offers to.
   */
  docnetWrites: boolean
  databaseUrl: string
  host: string
  port: number
  /** Appeals per DocNet request. */
  pageSize: number
  /** The assistant's model, through Google's API; undefined when no key is set, and the chat then shows previews. */
  assistant: { apiKey: string; model: string } | undefined
  /** The model that reads scans' text, through Google's API for now; undefined when no key is set, and no OCR. */
  ocr: { apiKey: string; model: string } | undefined
}

/**
 * The models when SUPLIKA_OCR_MODEL and SUPLIKA_ASSISTANT_MODEL are not set, both through Google's API with
 * GEMINI_API_KEY. Gemini for now: Gemma (gemma-4-26b-a4b-it) works for both and is as fast, and as an open-weights
 * model could run inside the regulator's infrastructure, but on the paid Tier 1 Google allows it only 16,000 input
 * tokens a minute (2026-12-26), which a conversation with tool calls exceeds. Set either variable to use Gemma.
 */
export const defaultOcrModel = 'gemini-3.5-flash'
export const defaultAssistantModel = 'gemini-3.5-flash'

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
    docnetWrites: env.SUPLIKA_DOCNET_WRITES === 'allow',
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
