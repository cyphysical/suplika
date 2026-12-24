import type { UIMessage } from 'ai'
import { Entity, Fields } from 'remult'

/**
 * A conversation with the assistant, as the chat shows it: its messages in the AI SDK's UI message form. Server-only:
 * the assistant's routes read and save it. There are no users yet, so every conversation belongs to whoever runs the
 * server.
 */
@Entity<AssistantChat>('assistant_chats', { allowApiCrud: false, allowApiRead: false })
export class AssistantChat {
  /** The chat's ID, chosen by the client. */
  @Fields.string()
  id = ''

  @Fields.json()
  messages: UIMessage[] = []

  @Fields.date({ dbName: 'created_at' })
  createdAt = new Date(0)

  @Fields.date({ dbName: 'updated_at' })
  updatedAt = new Date(0)
}
