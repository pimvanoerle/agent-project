import { useCallback, useRef, useState } from 'react'
import { Composer } from './components/Composer'
import { Transcript } from './components/Transcript'
import { sendCommand } from './lib/api'
import type { Message } from './types'

let nextId = 0
const makeId = () => `m${++nextId}`

function App() {
  const [messages, setMessages] = useState<Message[]>([])
  const [isStreaming, setIsStreaming] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  const appendToken = useCallback((id: string, text: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, content: m.content + text } : m)),
    )
  }, [])

  const finalize = useCallback(
    (id: string, status: Message['status'], error?: string) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? { ...m, status, error } : m)),
      )
      setIsStreaming(false)
      abortRef.current = null
    },
    [],
  )

  const handleSend = useCallback(
    async (prompt: string) => {
      const userMsg: Message = { id: makeId(), role: 'user', content: prompt, status: 'done' }
      const assistantId = makeId()
      const assistantMsg: Message = { id: assistantId, role: 'assistant', content: '', status: 'streaming' }
      const history = [...messages, userMsg]

      setMessages([...history, assistantMsg])
      setIsStreaming(true)

      const controller = new AbortController()
      abortRef.current = controller

      await sendCommand({
        prompt,
        history,
        signal: controller.signal,
        onToken: (text) => appendToken(assistantId, text),
        onDone: () => finalize(assistantId, 'done'),
        onError: (message) => finalize(assistantId, 'error', message),
      })
    },
    [messages, appendToken, finalize],
  )

  const handleStop = useCallback(() => {
    abortRef.current?.abort()
    setIsStreaming(false)
    setMessages((prev) =>
      prev.map((m) => (m.status === 'streaming' ? { ...m, status: 'done' } : m)),
    )
    abortRef.current = null
  }, [])

  return (
    <div className="flex h-full flex-col bg-zinc-950">
      <header className="border-b border-zinc-800 px-6 py-3">
        <h1 className="text-base font-semibold text-zinc-100">Agent Console</h1>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto">
        <Transcript messages={messages} />
      </main>
      <Composer onSend={handleSend} onStop={handleStop} isStreaming={isStreaming} />
    </div>
  )
}

export default App
