import { DefaultChatTransport, type ChatTransport, type UIMessage } from 'ai'
import { pageContext } from './pageContext'
import { previewTransport } from './previewTransport'

/** What the server says about its assistant. */
export interface AssistantState {
  /** The model that answers, or null when there is none and the chat answers with previews. */
  model: string | null
  /** The latest saved conversation, or null when there is none or no model. */
  chat: { id: string; messages: UIMessage[] } | null
  /** Why the server could not say, if it could not; the chat then answers with previews. */
  error?: string
}

let state: Promise<AssistantState> | undefined

/** The server's assistant state, asked once per page load. */
export function assistantState(): Promise<AssistantState> {
  state ??= fetch('/api/assistant')
    .then((r) =>
      r.ok
        ? (r.json() as Promise<AssistantState>)
        : { model: null, chat: null, error: `сервер відповів ${r.status} ${r.statusText}` },
    )
    .catch((err: unknown) => ({ model: null, chat: null, error: err instanceof Error ? err.message : String(err) }))
  return state
}

// The open page goes with every message, worked out when it is sent.
const server = new DefaultChatTransport<UIMessage>({ api: '/api/assistant', body: () => ({ context: pageContext() }) })

/** Sends the chat to the server's model when it has one, and answers with previews when it has none. */
export const assistantTransport: ChatTransport<UIMessage> = {
  async sendMessages(options) {
    return (await assistantState()).model ? server.sendMessages(options) : previewTransport.sendMessages(options)
  },
  async reconnectToStream(options) {
    return (await assistantState()).model ? server.reconnectToStream(options) : null
  },
}
