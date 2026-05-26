import { fetchEventSource } from '@microsoft/fetch-event-source'
import type { FileRef } from '../types'

export interface ChatStreamHandlers {
  onSession: (sessionId: string) => void
  onText: (text: string) => void
  onToolUse: (toolName: string) => void
  onFileWritten: (file: FileRef) => void
  onResult: () => void
  onError: (message: string) => void
  // Raw passthrough: called for every SSE event before chat routing.
  // The monitor panel uses this to log everything without opening a
  // second connection.
  onRawEvent?: (name: string, data: string) => void
}

export interface StreamChatOptions {
  text: string
  sessionId: string | null
  enabledMcpServers: string[]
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
  enabledMcpServers,
  signal,
  handlers,
}: StreamChatOptions): Promise<void> {
  try {
    await fetchEventSource(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        sessionId: sessionId ?? undefined,
        enabledMcpServers,
      }),
      signal,
      openWhenHidden: true,
      async onopen(response) {
        if (!response.ok) throw new Error(`Server returned ${response.status}`)
      },
      onmessage(ev) {
        handlers.onRawEvent?.(ev.event, ev.data)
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
// without the backend. Enabled with VITE_MOCK=1. Also emits realistic
// raw events so the monitor panel shows something useful.
export async function mockStream({
  text,
  signal,
  handlers,
}: StreamChatOptions): Promise<void> {
  const sid = 'mock-session-' + Date.now()
  const raw = (name: string, data: unknown) =>
    handlers.onRawEvent?.(name, JSON.stringify(data))

  raw('session_info', {
    model: 'claude-sonnet-4-6 (mock)',
    cwd: '/tmp/agent-sandbox',
    activeMcpServers: [],
    allowedTools: ['Read', 'Write', 'WebSearch'],
  })

  await delay(50)
  if (signal.aborted) return
  raw('system', { type: 'system', subtype: 'init', session_id: sid, model: 'mock' })
  handlers.onSession(sid)

  await delay(80)
  if (signal.aborted) return
  raw('assistant', {
    message: {
      content: [{ type: 'tool_use', name: 'WebSearch', input: { query: text } }],
    },
  })
  handlers.onToolUse('WebSearch')

  const chunks = [
    `You asked: **${text}**\n\n`,
    'Here is a sample response with a list:\n\n',
    '- one\n- two\n- three\n\n',
    '```ts\nconsole.log("hello")\n```',
  ]
  const combined = chunks.join('')
  for (const chunk of chunks) {
    if (signal.aborted) return
    await delay(60)
    handlers.onText(chunk)
  }
  raw('assistant', {
    message: { content: [{ type: 'text', text: combined }] },
  })

  const file = { name: 'mock-results.csv', size: 1234, url: '/api/files/mock-results.csv' }
  raw('file_written', file)
  handlers.onFileWritten(file)

  raw('result', {
    subtype: 'success',
    is_error: false,
    num_turns: 1,
    total_cost_usd: 0.0001,
    duration_ms: 250,
    usage: { input_tokens: 12, output_tokens: 34 },
  })
  handlers.onResult()
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
