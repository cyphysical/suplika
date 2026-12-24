import { DefaultChatTransport, type ChatTransport, type UIMessage } from 'ai'
import { previewTransport } from './previewTransport'

let model: Promise<string | null> | undefined

/** The model the server's assistant uses, or null when it has none; asked once per page load. */
export function assistantModel(): Promise<string | null> {
  model ??= fetch('/api/assistant')
    .then((r) => (r.ok ? (r.json() as Promise<{ model: string | null }>) : { model: null }))
    .then((j) => j.model)
    .catch(() => null)
  return model
}

const server = new DefaultChatTransport<UIMessage>({ api: '/api/assistant' })

/** Sends the chat to the server's model when it has one, and answers with previews when it has none. */
export const assistantTransport: ChatTransport<UIMessage> = {
  async sendMessages(options) {
    return (await assistantModel()) ? server.sendMessages(options) : previewTransport.sendMessages(options)
  },
  async reconnectToStream(options) {
    return (await assistantModel()) ? server.reconnectToStream(options) : null
  },
}
