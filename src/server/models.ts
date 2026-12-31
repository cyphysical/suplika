import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { LanguageModel } from 'ai'

/** A model and the API that serves it: Google's own, or OpenRouter's OpenAI-compatible one. */
export interface ModelConfig {
  provider: 'google' | 'openrouter'
  apiKey: string
  /** The model's name at that provider, such as gemini-3.5-flash or google/gemma-4-31b-it. */
  model: string
}

/** The AI SDK model for config. */
export function languageModel(config: ModelConfig): LanguageModel {
  switch (config.provider) {
    case 'google':
      return createGoogleGenerativeAI({ apiKey: config.apiKey })(config.model)
    case 'openrouter':
      return createOpenAICompatible({
        name: 'openrouter',
        baseURL: 'https://openrouter.ai/api/v1',
        apiKey: config.apiKey,
      })(config.model)
  }
}
