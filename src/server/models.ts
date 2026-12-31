import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { LanguageModel } from 'ai'

/**
 * A model and the API that serves it: Google's own, or an OpenAI-compatible one at baseURL, such as OpenRouter's or a
 * vLLM server's.
 */
export type ModelConfig = {
  apiKey: string
  /** The model's name at that provider, such as gemini-3.5-flash or google/gemma-4-31b-it. */
  model: string
} & ({ provider: 'google' } | { provider: 'openai-compatible'; baseURL: string })

/** The AI SDK model for config. */
export function languageModel(config: ModelConfig): LanguageModel {
  switch (config.provider) {
    case 'google':
      return createGoogleGenerativeAI({ apiKey: config.apiKey })(config.model)
    case 'openai-compatible':
      return createOpenAICompatible({ name: 'openai-compatible', baseURL: config.baseURL, apiKey: config.apiKey })(
        config.model,
      )
  }
}

/** The model and where it runs, for the log: Google, or the OpenAI-compatible server's host. */
export function describeModel(config: ModelConfig): string {
  return `${config.model} at ${config.provider === 'google' ? 'Google' : new URL(config.baseURL).host}`
}

/** Whether the model reads PDFs itself: Gemini through Google's API does; behind an OpenAI-compatible API, not. */
export function readsPdf(config: ModelConfig): boolean {
  return config.provider === 'google'
}
