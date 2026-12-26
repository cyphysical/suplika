import { Chat, useChat } from '@ai-sdk/react'
import { getToolName, isToolUIPart, lastAssistantMessageIsCompleteWithApprovalResponses, type UIMessage } from 'ai'
import {
  CitizenApproval,
  ClassificationApproval,
  RegistrationApproval,
  ResolutionApproval,
  RequestApproval,
} from '@/assistant/Approval'
import { openPage, toolEvents } from '@/assistant/events'
import { Pending } from '@/assistant/Pending'
import { ArrowUpIcon, BotIcon, ChevronRightIcon, LoaderIcon, SquareIcon, SquarePenIcon, XIcon } from 'lucide-react'
import { useEffect, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { IconButton } from '@/components/IconButton'
import { errorText } from '@/errors'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from '@/components/ui/input-group'
import { Message, MessageContent } from '@/components/ui/message'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller'
import { assistantState, assistantTransport } from './assistantTransport'
import { plannedTools, stepLabel, type ToolName } from './tools'
import { pageContext } from './pageContext'
import { suggestionsFor } from './suggestions'
import { useLocation } from 'react-router'
import { remult } from 'remult'
import { Appeal } from '../../shared/Appeal'

/**
 * The current conversation, kept while the tab is open: closing the panel or changing pages does not end it. The
 * server saves it with every reply, and a new page starts from the latest saved one.
 */
let current = newChat()
/**
 * A conversation with the server. When a reply changed an appeal, by recognizing its document or writing to DocNet, it
 * tells the page, so an open appeal shows the change (see toolEvents). Once the person confirms or rejects a change the
 * assistant proposed, the conversation goes on by itself.
 */
function newChat(id?: string, messages?: UIMessage[]): Chat<UIMessage> {
  return new Chat<UIMessage>({
    id,
    messages,
    transport: assistantTransport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onFinish: ({ message }) => {
      for (const p of message.parts) {
        if (!isToolUIPart(p) || p.state !== 'output-available') continue
        const event = toolEvents[getToolName(p)]
        const output = p.output as { appealId?: unknown; path?: unknown } | undefined
        if (event && typeof output?.appealId === 'string') {
          window.dispatchEvent(new CustomEvent(event, { detail: output.appealId }))
        }
        // A tool that prepared something on a page, such as a request to a provider, opens it.
        if (getToolName(p) === 'open_provider_request' && typeof output?.path === 'string') {
          window.dispatchEvent(new CustomEvent(openPage, { detail: output.path }))
        }
      }
    },
  })
}

/** Whether the page has tried to start from the saved conversation; it does so once, not after «Нова розмова». */
let restored = false

/**
 * The assistant: a chat in a panel on the right, through which the user asks Suplika to do things. Its actions are to
 * come from a local MCP server that forwards them to Suplika's server; until a model is connected, previewTransport
 * answers instead.
 */
export function AssistantPanel({ onClose }: { onClose: () => void }) {
  const [chat, setChat] = useState(current)
  const { messages, sendMessage, status, stop, error, addToolApprovalResponse } = useChat({ chat })
  const decide = (approvalId: string, approved: boolean) => void addToolApprovalResponse({ id: approvalId, approved })
  // The model that answers, null for previews; undefined until the server says.
  const [model, setModel] = useState<string | null>()
  const [stateError, setStateError] = useState<string>()
  useEffect(() => {
    let live = true
    void assistantState().then((s) => {
      if (!live) return
      setModel(s.model)
      setStateError(s.error)
      if (!restored && s.chat && current.messages.length === 0) {
        current = newChat(s.chat.id, s.chat.messages)
        setChat(current)
      }
      restored = true
    })
    return () => {
      live = false
    }
  }, [])
  const startOver = () => {
    current = newChat()
    setChat(current)
  }
  const [input, setInput] = useState('')
  const busy = status === 'submitted' || status === 'streaming'

  const send = (text: string) => {
    const t = text.trim()
    if (!t || busy) return
    void sendMessage({ text: t })
    setInput('')
  }

  const [width, setWidth] = usePanelWidth()

  return (
    <aside
      className="sticky top-2 m-2 ml-0 flex h-[calc(100svh-1rem)] shrink-0 flex-col self-start rounded-xl bg-background shadow-sm"
      style={{ width }}
      aria-label="Асистент"
    >
      <ResizeHandle width={width} onResize={setWidth} />
      <div className="flex h-(--header-height) shrink-0 items-center gap-2 border-b px-4">
        <BotIcon className="size-4 text-muted-foreground" />
        <h2 className="text-base font-medium">Асистент</h2>
        <div className="ml-auto flex items-center gap-1">
          <IconButton
            variant="ghost"
            size="icon-sm"
            label="Нова розмова"
            icon={<SquarePenIcon />}
            disabled={messages.length === 0 || busy}
            onClick={startOver}
          />
          <IconButton variant="ghost" size="icon-sm" label="Сховати асистента" icon={<XIcon />} onClick={onClose} />
        </div>
      </div>

      {/* Only when something is off: the server failed, or no model is set up and the preview answers. */}
      {(stateError || model === null) && (
        <p className="mx-3 mt-3 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
          {stateError
            ? `Асистент недоступний: ${stateError}. Поки що відповідає попередній перегляд; оновіть сторінку, щоб спробувати знову.`
            : 'Попередній перегляд: модель не підключено. Асистент показує, які дії Супліки викликав би, але не виконує їх.'}
        </p>
      )}

      <MessageScrollerProvider>
        <MessageScroller className="flex-1">
          <MessageScrollerViewport>
            <MessageScrollerContent className="p-4">
              {messages.length === 0 ? (
                <Empty onPick={send} />
              ) : (
                messages.map((m) => (
                  <MessageScrollerItem key={m.id} scrollAnchor={m.role === 'user'}>
                    <ChatMessage message={m} onDecide={decide} />
                  </MessageScrollerItem>
                ))
              )}
              {busy && <Pending tool={runningTool(messages)} />}
              {error && <p className="text-sm text-destructive">Асистент не відповів: {errorText(error)}</p>}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>

      <form
        className="p-3"
        onSubmit={(e) => {
          e.preventDefault()
          send(input)
        }}
      >
        <InputGroup>
          <InputGroupTextarea
            placeholder="Попросіть Супліку щось зробити…"
            aria-label="Повідомлення асистентові"
            className="max-h-40 min-h-16"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends; Shift+Enter starts a new line.
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send(input)
              }
            }}
          />
          <InputGroupAddon align="block-end">
            <span className="text-xs text-muted-foreground">Enter — надіслати, Shift+Enter — новий рядок</span>
            {busy ? (
              <InputGroupButton
                type="button"
                variant="default"
                size="icon-sm"
                className="ml-auto rounded-full"
                aria-label="Зупинити"
                onClick={() => void stop()}
              >
                <SquareIcon />
              </InputGroupButton>
            ) : (
              <InputGroupButton
                type="submit"
                variant="default"
                size="icon-sm"
                className="ml-auto rounded-full"
                aria-label="Надіслати"
                disabled={!input.trim()}
              >
                <ArrowUpIcon />
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
      </form>
    </aside>
  )
}

/** An empty chat: what the assistant can do on the page now open, and requests to start from. */
function Empty({ onPick }: { onPick: (text: string) => void }) {
  const location = useLocation()
  const page = pageContext(location as unknown as Location)
  // An appeal's state decides its next step, so its page offers that step.
  const [state, setState] = useState<{ appealId: string; state: string }>()
  useEffect(() => {
    if (!page.appealId) return
    let current = true
    const appealId = page.appealId
    remult
      .repo(Appeal)
      .findId(appealId)
      .then((a) => current && a && setState({ appealId, state: a.state }))
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [page.appealId])
  const { hint, requests } = suggestionsFor(page, state?.appealId === page.appealId ? state?.state : undefined)
  return (
    <div className="flex flex-col gap-4 py-6">
      <div className="space-y-1 text-center">
        <BotIcon className="mx-auto size-8 text-muted-foreground" />
        <p className="font-medium">Чим допомогти?</p>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
      <div className="flex flex-col gap-2">
        {requests.map((s) => (
          <button
            key={s}
            type="button"
            className="rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-muted"
            onClick={() => onPick(s)}
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  )
}

/** The card each tool that changes DocNet shows for the person to confirm, by tool name. */
const approvalCards: Record<
  string,
  | ((props: { input: unknown; decided: boolean | undefined; onDecide: (approved: boolean) => void }) => ReactNode)
  | undefined
> = {
  create_resolution_in_docnet: ({ input, ...rest }) => (
    <ResolutionApproval input={input as Parameters<typeof ResolutionApproval>[0]['input']} {...rest} />
  ),
  register_appeal_in_docnet: ({ input, ...rest }) => <RegistrationApproval input={input as { id: string }} {...rest} />,
  create_provider_request_in_docnet: ({ input, ...rest }) => (
    <RequestApproval input={input as Parameters<typeof RequestApproval>[0]['input']} {...rest} />
  ),
  set_appeal_citizen_in_docnet: ({ input, ...rest }) => (
    <CitizenApproval input={input as Parameters<typeof CitizenApproval>[0]['input']} {...rest} />
  ),
  set_appeal_classification_in_docnet: ({ input, ...rest }) => (
    <ClassificationApproval input={input as Parameters<typeof ClassificationApproval>[0]['input']} {...rest} />
  ),
}

function ChatMessage({
  message,
  onDecide,
}: {
  message: UIMessage
  onDecide: (approvalId: string, approved: boolean) => void
}) {
  if (message.role === 'user') {
    return (
      <Message align="end">
        <MessageContent>
          <Bubble align="end">
            <BubbleContent className="whitespace-pre-wrap">
              {message.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('')}
            </BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
    )
  }

  // Tool calls in a row fold into one line of steps; a card asking for a decision, and text, stand on their own.
  const blocks: ({ kind: 'steps'; steps: Step[] } | { kind: 'other'; node: ReactNode })[] = []
  const addStep = (step: Step) => {
    const last = blocks.at(-1)
    if (last?.kind === 'steps') last.steps.push(step)
    else blocks.push({ kind: 'steps', steps: [step] })
  }
  message.parts.forEach((p, i) => {
    if (p.type === 'dynamic-tool') {
      addStep({ name: p.toolName, input: p.input, state: p.state, preview: true })
    } else if (isToolUIPart(p) && p.approval && approvalCards[getToolName(p)]) {
      blocks.push({
        kind: 'other',
        node: (
          <div key={i}>
            {approvalCards[getToolName(p)]!({
              input: p.input,
              decided: p.state === 'approval-requested' ? undefined : p.approval.approved,
              onDecide: (approved) => onDecide(p.approval!.id, approved),
            })}
          </div>
        ),
      })
      if (p.state === 'output-available' || p.state === 'output-error') addStep(toolStep(p))
    } else if (isToolUIPart(p)) {
      addStep(toolStep(p))
    } else if (p.type === 'text') {
      blocks.push({ kind: 'other', node: <Text key={i} text={p.text} /> })
    }
  })

  return (
    <Message>
      <MessageContent>
        {blocks.map((b, i) => (b.kind === 'steps' ? <Steps key={`steps-${i}`} steps={b.steps} /> : b.node))}
      </MessageContent>
    </Message>
  )
}

/** One tool call, as the chat lists it. */
interface Step {
  name: string
  input: unknown
  state: string
  output?: unknown
  errorText?: string
  /** A call only guessed by the preview, shown when no model is connected; it never ran. */
  preview?: boolean
}

function toolStep(p: Parameters<typeof getToolName>[0]): Step {
  return {
    name: getToolName(p),
    input: p.input,
    state: p.state,
    output: p.state === 'output-available' ? p.output : undefined,
    errorText: p.state === 'output-error' ? p.errorText : undefined,
  }
}

const running = (s: Step) => !s.preview && (s.state === 'input-streaming' || s.state === 'input-available')

/** «1 крок», «3 кроки», «5 кроків». */
function stepCount(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  const word =
    mod10 === 1 && mod100 !== 11
      ? 'крок'
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? 'кроки'
        : 'кроків'
  return `${n} ${word}`
}

/**
 * Tool calls in a row, folded into one quiet line, as Claude shows its own: what the assistant is doing while it
 * works, then how many steps it took. Open, it lists them in plain words; each opens on the developer's details.
 */
function Steps({ steps }: { steps: Step[] }) {
  const current = steps.find(running)
  const failed = steps.filter((s) => s.state === 'output-error').length
  const summary = current
    ? `${stepLabel(current.name)}…`
    : steps.length === 1
      ? stepLabel(steps[0]!.name)
      : stepCount(steps.length)
  return (
    <details className="group text-xs text-muted-foreground">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 py-0.5 hover:text-foreground">
        {current ? (
          <LoaderIcon className="size-3.5 animate-spin" />
        ) : (
          <ChevronRightIcon className="size-3.5 transition-transform group-open:rotate-90" />
        )}
        <span>{summary}</span>
        {failed > 0 && <span className="text-destructive">· помилок: {failed}</span>}
      </summary>
      <ul className="mt-1 ml-1.5 space-y-1 border-l pl-3">
        {steps.map((s, i) => (
          <li key={i}>
            <ToolCall {...s} />
          </li>
        ))}
      </ul>
    </details>
  )
}

/**
 * A call of one of Suplika's tools, with its arguments and, once it ran, its result. A preview's call was only guessed
 * and never ran.
 */
function ToolCall({
  name,
  input,
  state,
  output,
  errorText,
  preview = false,
}: {
  name: string
  input: unknown
  state: string
  output?: unknown
  errorText?: string
  preview?: boolean
}) {
  const description = Object.hasOwn(plannedTools, name) ? plannedTools[name as ToolName] : undefined
  const status =
    state === 'output-error'
      ? 'помилка'
      : state === 'output-denied'
        ? 'відхилено'
        : state === 'approval-requested'
          ? 'чекає підтвердження'
          : state === 'output-available'
            ? preview
              ? 'не виконано'
              : 'виконано'
            : 'виклик…'
  return (
    <details className="group/step">
      <summary className="flex cursor-pointer list-none items-center gap-2 hover:text-foreground">
        <span>{stepLabel(name)}</span>
        <span className={state === 'output-error' ? 'text-destructive' : 'opacity-70'}>· {status}</span>
      </summary>
      <div className="mt-1 space-y-2 text-foreground">
        <p className="text-muted-foreground">
          <span className="font-mono">{name}</span>
          {description && <> — {description}</>}
        </p>
        <pre className="overflow-x-auto rounded bg-muted p-2">{JSON.stringify(input, null, 2)}</pre>
        {output !== undefined && (
          <pre className="max-h-60 overflow-auto rounded bg-muted p-2">{JSON.stringify(output, null, 2)}</pre>
        )}
        {errorText && <p className="text-destructive">{errorText}</p>}
      </div>
    </details>
  )
}

/** The assistant's text, with **bold** marked; a Markdown renderer can come with the model. */
function Text({ text }: { text: string }) {
  return (
    <p className="leading-relaxed whitespace-pre-wrap">
      {text
        .split(/(\*\*[^*]+\*\*)/)
        .map((s, i) => (s.startsWith('**') && s.endsWith('**') ? <strong key={i}>{s.slice(2, -2)}</strong> : s))}
    </p>
  )
}

/** The panel's width in pixels: the default, and the narrowest. The widest is a share of the window. */
const defaultWidth = 384
const minWidth = 320
const maxShare = 0.6

function clampWidth(w: number): number {
  return Math.round(Math.min(Math.max(w, minWidth), Math.max(minWidth, window.innerWidth * maxShare)))
}

/** The panel's width, kept across visits. */
function usePanelWidth(): [number, (w: number) => void] {
  const [width, setWidthState] = useState(() =>
    clampWidth(Number(localStorage.getItem('suplika.assistant.width')) || defaultWidth),
  )
  const setWidth = (w: number) => {
    const c = clampWidth(w)
    localStorage.setItem('suplika.assistant.width', String(c))
    setWidthState(c)
  }
  return [width, setWidth]
}

/**
 * The panel's left edge, to drag for a different width. Double-click restores the default; with focus, the arrow keys
 * change it in steps.
 */
function ResizeHandle({ width, onResize }: { width: number; onResize: (w: number) => void }) {
  const [drag, setDrag] = useState<{ x: number; width: number }>()

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ x: e.clientX, width })
  }
  // The panel is on the right: dragging left widens it.
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag) onResize(drag.width + drag.x - e.clientX)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 64 : 16
    if (e.key === 'ArrowLeft') onResize(width + step)
    else if (e.key === 'ArrowRight') onResize(width - step)
    else return
    e.preventDefault()
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Ширина асистента: перетягніть або змініть стрілками; подвійне клацання повертає типову"
      aria-valuenow={width}
      aria-valuemin={minWidth}
      tabIndex={0}
      title="Перетягніть, щоб змінити ширину; подвійне клацання повертає типову"
      className={
        'absolute inset-y-0 -left-2 z-20 w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 ' +
        'after:left-1/2 after:w-px after:-translate-x-1/2 after:transition-colors hover:after:w-0.5 hover:after:bg-primary/50 ' +
        'focus-visible:after:w-0.5 focus-visible:after:bg-ring ' +
        (drag ? 'after:w-0.5 after:bg-primary' : '')
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => setDrag(undefined)}
      onPointerCancel={() => setDrag(undefined)}
      onDoubleClick={() => onResize(defaultWidth)}
      onKeyDown={onKeyDown}
    />
  )
}

/** The tool the reply is running now, if its latest part is a call still waiting for its result. */
function runningTool(messages: UIMessage[]): string | undefined {
  const last = messages.at(-1)
  const part = last?.role === 'assistant' ? last.parts.at(-1) : undefined
  return part && isToolUIPart(part) && (part.state === 'input-streaming' || part.state === 'input-available')
    ? getToolName(part)
    : undefined
}
