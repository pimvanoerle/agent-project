import { fetchEventSource } from '@microsoft/fetch-event-source'
import type { Message } from '../types'

export interface SendCommandOptions {
  prompt: string
  history: Message[]
  signal: AbortSignal
  onToken: (text: string) => void
  onDone: () => void
  onError: (message: string) => void
}

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000/chat'
const MOCK = import.meta.env.VITE_MOCK === '1'

export async function sendCommand(opts: SendCommandOptions): Promise<void> {
  if (MOCK) return mockStream(opts)
  return liveStream(opts)
}

async function liveStream({
  prompt,
  history,
  signal,
  onToken,
  onDone,
  onError,
}: SendCommandOptions): Promise<void> {
  try {
    await fetchEventSource(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, history }),
      signal,
      openWhenHidden: true,
      async onopen(response) {
        if (!response.ok) {
          throw new Error(`Server returned ${response.status}`)
        }
      },
      onmessage(ev) {
        if (ev.event === 'token') {
          const data = JSON.parse(ev.data) as { text: string }
          onToken(data.text)
        } else if (ev.event === 'done') {
          onDone()
        } else if (ev.event === 'error') {
          const data = JSON.parse(ev.data) as { message: string }
          onError(data.message)
        }
      },
      onerror(err) {
        throw err
      },
    })
  } catch (err) {
    if (signal.aborted) return
    onError(err instanceof Error ? err.message : String(err))
  }
}

// Streams a canned response one chunk at a time so the UI is usable
// before the backend exists. Enabled with VITE_MOCK=1.
export async function mockStream({
  prompt,
  signal,
  onToken,
  onDone,
}: SendCommandOptions): Promise<void> {
  const reply = `You said: **${prompt}**\n\nHere is a sample response with a list:\n\n- one\n- two\n- three\n\n\`\`\`ts\nconsole.log('hello')\n\`\`\``
  const chunks = reply.match(/.{1,8}/gs) ?? []
  for (const chunk of chunks) {
    if (signal.aborted) return
    await delay(40)
    onToken(chunk)
  }
  onDone()
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
