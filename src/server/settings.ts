import type { ModelConfig } from './models.js'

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
  /** The assistant's model; undefined when no key is set, and the chat then shows previews. */
  assistant: ModelConfig | undefined
  /** The model that reads scans' text; undefined when no key is set, and no OCR. */
  ocr: ModelConfig | undefined
}

/**
 * The model when SUPLIKA_OCR_MODEL and SUPLIKA_ASSISTANT_MODEL are not set and OPENROUTER_API_KEY is: Gemma 4 31B,
 * the Gemma that read handwriting best (DECISIONS.md), through OpenRouter, without Google's low limits for Gemma.
 */
export const defaultOpenRouterModel = 'google/gemma-4-31b-it'

const openRouterURL = 'https://openrouter.ai/api/v1'

/**
 * The models when SUPLIKA_OCR_MODEL and SUPLIKA_ASSISTANT_MODEL are not set and only GEMINI_API_KEY is, through
 * Google's API. Gemini for now: Gemma (gemma-4-26b-a4b-it) works for both and is as fast, and as an open-weights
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

  if ((env.SUPLIKA_MODEL_URL ?? '') !== '') {
    for (const name of ['SUPLIKA_ASSISTANT_MODEL', 'SUPLIKA_OCR_MODEL']) {
      if ((env[name] ?? '') === '') problems.push(`${name} is not set, which SUPLIKA_MODEL_URL needs`)
    }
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
    assistant: modelConfig(env, env.SUPLIKA_ASSISTANT_MODEL, defaultAssistantModel),
    ocr: modelConfig(env, env.SUPLIKA_OCR_MODEL, defaultOcrModel),
  }
}

/**
 * Through the OpenAI-compatible server at SUPLIKA_MODEL_URL when it is set (with SUPLIKA_MODEL_API_KEY, if the server
 * needs one), else OpenRouter when OPENROUTER_API_KEY is, else Google's API when GEMINI_API_KEY is, else no model.
 */
function modelConfig(
  env: Record<string, string | undefined>,
  model: string | undefined,
  googleDefault: string,
): ModelConfig | undefined {
  if ((env.SUPLIKA_MODEL_URL ?? '') !== '') {
    return {
      provider: 'openai-compatible',
      baseURL: env.SUPLIKA_MODEL_URL!,
      apiKey: env.SUPLIKA_MODEL_API_KEY ?? '',
      model: model ?? '',
    }
  }
  if ((env.OPENROUTER_API_KEY ?? '') !== '') {
    return {
      provider: 'openai-compatible',
      baseURL: openRouterURL,
      apiKey: env.OPENROUTER_API_KEY!,
      model: model || defaultOpenRouterModel,
    }
  }
  if ((env.GEMINI_API_KEY ?? '') !== '') {
    return { provider: 'google', apiKey: env.GEMINI_API_KEY!, model: model || googleDefault }
  }
  return undefined
}

/** Whether host is a loopback address, which only this machine can reach. */
export function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host)
}
