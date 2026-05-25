import { fetchEventSource } from '@microsoft/fetch-event-source'
import type { FileRef } from '../types'

export interface ChatStreamHandlers {
  onSession: (sessionId: string) => void
  onText: (text: string) => void
  onToolUse: (toolName: string) => void
  onFileWritten: (file: FileRef) => void
  onResult: () => void
  onError: (message: string) => void
}

export interface StreamChatOptions {
  text: string
  sessionId: string | null
  signal: AbortSignal
  handlers: ChatStreamHandlers
}

// Origin-relative on purpose: in dev, Vite proxies /api to the backend.
// In any same-origin deploy this also works as-is. If/when frontend and
// backend split across origins, add an env-driven base URL then.
const API_URL = '/api/chat'
const MOCK = import.meta.env.VITE_MOCK === '1'

export async function streamChat(opts: StreamChatOptions): Promise<void> {
  if (MOCK) return mockStream(opts)
  return liveStream(opts)
}

async function liveStream({
  text,
  sessionId,
  signal,
  handlers,
}: StreamChatOptions): Promise<void> {
  try {
    await fetchEventSource(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, sessionId: sessionId ?? undefined }),
      signal,
      openWhenHidden: true,
      async onopen(response) {
        if (!response.ok) throw new Error(`Server returned ${response.status}`)
      },
      onmessage(ev) {
        dispatch(ev.event, ev.data, handlers)
      },
      onerror(err) {
        throw err
      },
    })
  } catch (err) {
    if (signal.aborted) return
    handlers.onError(err instanceof Error ? err.message : String(err))
  }
}

// Routes a single SSE event from the backend (which forwards SDKMessages
// verbatim, plus our own file_written) into the right handler callback.
// Exported for tests.
export function dispatch(event: string, data: string, h: ChatStreamHandlers) {
  if (event === 'done') return
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch {
    return
  }
  const msg = parsed as Record<string, unknown>

  if (event === 'system') {
    const sid = msg.session_id
    if (typeof sid === 'string' && sid.length > 0) h.onSession(sid)
    return
  }
  if (event === 'assistant') {
    const message = msg.message as { content?: Array<Record<string, unknown>> } | undefined
    for (const block of message?.content ?? []) {
      if (block.type === 'text' && typeof block.text === 'string') {
        h.onText(block.text)
      } else if (block.type === 'tool_use' && typeof block.name === 'string') {
        h.onToolUse(block.name)
      }
    }
    return
  }
  if (event === 'file_written') {
    const { name, size, url } = msg as { name?: string; size?: number; url?: string }
    if (typeof name === 'string' && typeof url === 'string' && typeof size === 'number') {
      h.onFileWritten({ name, size, url })
    }
    return
  }
  if (event === 'result') {
    h.onResult()
    return
  }
  if (event === 'error') {
    const m = (msg.message as string | undefined) ?? 'Unknown error'
    h.onError(m)
  }
}

// Mock that drives the same handler callbacks; lets the UI be developed
// without the backend. Enabled with VITE_MOCK=1.
export async function mockStream({
  text,
  signal,
  handlers,
}: StreamChatOptions): Promise<void> {
  await delay(50)
  if (signal.aborted) return
  handlers.onSession('mock-session-' + Date.now())

  await delay(80)
  if (signal.aborted) return
  handlers.onToolUse('WebSearch')

  const chunks = [
    `You asked: **${text}**\n\n`,
    'Here is a sample response with a list:\n\n',
    '- one\n- two\n- three\n\n',
    '```ts\nconsole.log("hello")\n```',
  ]
  for (const chunk of chunks) {
    if (signal.aborted) return
    await delay(60)
    handlers.onText(chunk)
  }

  handlers.onFileWritten({
    name: 'mock-results.csv',
    size: 1234,
    url: '/api/files/mock-results.csv',
  })

  handlers.onResult()
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
