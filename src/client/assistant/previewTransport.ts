import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai'
import { plannedTools, type ToolName } from './tools'

/** Which planned tool a request would most likely use, guessed from its words. */
function guessTool(text: string): { name: ToolName; input: Record<string, unknown> } {
  const t = text.toLowerCase()
  const number = /\b\d{2,}(?:[-/]\S+)?\b/.exec(text)?.[0]
  if (/docnet|днк|імпорт/.test(t) && /громадян/.test(t)) return { name: 'search_docnet_citizens', input: { name: '…' } }
  if (/імпорт/.test(t)) {
    const period = /тижд/.test(t) ? '7d' : /рік|року/.test(t) ? '365d' : '30d'
    return /отрима|покаж|спис|які/.test(t)
      ? { name: 'list_docnet_appeals', input: { period } }
      : { name: 'import_appeals', input: { docnetIds: ['…'] } }
  }
  if (/признач|змін.*громадян|інш.*громадян/.test(t))
    return { name: 'assign_citizen', input: { appealId: number ?? '…', citizenId: '…' } }
  if (/громадян|заявник|адрес|телефон|email|пошт/.test(t)) return { name: 'search_citizens', input: { query: '…' } }
  if (number) return { name: 'get_appeal', input: { regNumber: number } }
  return { name: 'search_appeals', input: { query: text.slice(0, 80) } }
}

/** A stream that hands out chunks a little apart, as a model's reply arrives. */
function stream(chunks: UIMessageChunk[], signal: AbortSignal | undefined): ReadableStream<UIMessageChunk> {
  return new ReadableStream({
    async start(controller) {
      for (const chunk of chunks) {
        if (signal?.aborted) break
        await new Promise((r) => setTimeout(r, chunk.type === 'text-delta' ? 25 : 300))
        controller.enqueue(chunk)
      }
      controller.close()
    },
  })
}

/**
 * Stands in for the model while none is connected: answers each request by showing which of Suplika's tools it would
 * call, without calling it, so the chat can be seen working. Replace it with the real transport when the model and the
 * MCP server exist.
 */
export const previewTransport: ChatTransport<UIMessage> = {
  sendMessages({ messages, abortSignal }) {
    const last = messages.at(-1)
    const text = last?.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join(' ') ?? ''
    const tool = guessTool(text)
    const toolCallId = crypto.randomUUID()
    const reply =
      `Модель ще не підключено, тож нічого не виконано. Коли підключимо, на такий запит я викличу інструмент ` +
      `**${tool.name}** («${plannedTools[tool.name]}») через MCP-сервер Супліки й покажу тут його результат.`
    const words = reply.match(/\S+\s*/g) ?? []

    return Promise.resolve(
      stream(
        [
          { type: 'start' },
          { type: 'tool-input-available', toolCallId, toolName: tool.name, input: tool.input, dynamic: true },
          {
            type: 'tool-output-available',
            toolCallId,
            output: { виконано: false, причина: 'модель і MCP-сервер ще не підключено' },
            dynamic: true,
          },
          { type: 'text-start', id: 't1' },
          ...words.map((delta): UIMessageChunk => ({ type: 'text-delta', id: 't1', delta })),
          { type: 'text-end', id: 't1' },
          { type: 'finish' },
        ],
        abortSignal,
      ),
    )
  },
  reconnectToStream() {
    return Promise.resolve(null)
  },
}
