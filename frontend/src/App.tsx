import { useCallback, useRef, useState } from 'react'
import { Composer } from './components/Composer'
import { Transcript } from './components/Transcript'
import { streamChat } from './lib/api'
import type { Message } from './types'

let nextId = 0
const makeId = () => `m${++nextId}`

function App() {
  const [messages, setMessages] = useState<Message[]>([])
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [isStreaming, setIsStreaming] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  const patchAssistant = useCallback(
    (id: string, patch: (m: Message) => Message) => {
      setMessages((prev) => prev.map((m) => (m.id === id ? patch(m) : m)))
    },
    [],
  )

  const handleSend = useCallback(
    async (text: string) => {
      const userMsg: Message = { id: makeId(), role: 'user', content: text, status: 'done' }
      const assistantId = makeId()
      const assistantMsg: Message = {
        id: assistantId,
        role: 'assistant',
        content: '',
        status: 'streaming',
      }

      setMessages((prev) => [...prev, userMsg, assistantMsg])
      setIsStreaming(true)

      const controller = new AbortController()
      abortRef.current = controller

      await streamChat({
        text,
        sessionId,
        signal: controller.signal,
        handlers: {
          onSession: (sid) => setSessionId(sid),
          onText: (chunk) =>
            patchAssistant(assistantId, (m) => ({ ...m, content: m.content + chunk })),
          onToolUse: (name) =>
            patchAssistant(assistantId, (m) => ({
              ...m,
              content: m.content + `\n\n_used ${name}_\n\n`,
            })),
          onFileWritten: (file) =>
            patchAssistant(assistantId, (m) => {
              const others = (m.files ?? []).filter((f) => f.url !== file.url)
              return { ...m, files: [...others, file] }
            }),
          onResult: () => {
            patchAssistant(assistantId, (m) => ({ ...m, status: 'done' }))
            setIsStreaming(false)
            abortRef.current = null
          },
          onError: (message) => {
            patchAssistant(assistantId, (m) => ({ ...m, status: 'error', error: message }))
            setIsStreaming(false)
            abortRef.current = null
          },
        },
      })
    },
    [sessionId, patchAssistant],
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
      <header className="flex items-baseline justify-between border-b border-zinc-800 px-6 py-3">
        <h1 className="text-base font-semibold text-zinc-100">Agent Console</h1>
        <span className="text-xs text-zinc-500">
          {sessionId ? `session ${sessionId.slice(0, 8)}` : 'new session'}
        </span>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto">
        <Transcript messages={messages} />
      </main>
      <Composer onSend={handleSend} onStop={handleStop} isStreaming={isStreaming} />
    </div>
  )
}

export default App
