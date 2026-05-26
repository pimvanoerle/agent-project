import { useCallback, useEffect, useRef, useState } from 'react'
import { Composer } from './components/Composer'
import { MonitorPanel } from './components/MonitorPanel'
import { ToolsPopover } from './components/ToolsPopover'
import { Transcript } from './components/Transcript'
import { streamChat } from './lib/api'
import { loadEnabledMcp, saveEnabledMcp } from './lib/mcp'
import { useMonitor } from './state/MonitorContext'
import type { Message } from './types'

let nextId = 0
const makeId = () => `m${++nextId}`

function App() {
  const [messages, setMessages] = useState<Message[]>([])
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [isStreaming, setIsStreaming] = useState(false)
  const [enabledMcp, setEnabledMcp] = useState<string[]>(() => loadEnabledMcp())
  const [monitorOpen, setMonitorOpen] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const { state: monitor, dispatch: monitorDispatch } = useMonitor()

  useEffect(() => {
    saveEnabledMcp(enabledMcp)
  }, [enabledMcp])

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
      monitorDispatch({ type: 'newQuery' })

      const controller = new AbortController()
      abortRef.current = controller

      try {
        await streamChat({
          text,
          sessionId,
          enabledMcpServers: enabledMcp,
          signal: controller.signal,
          handlers: {
            onRawEvent: (name, data) => monitorDispatch({ type: 'event', name, data }),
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
      } finally {
        monitorDispatch({ type: 'streamEnd' })
      }
    },
    [sessionId, enabledMcp, patchAssistant, monitorDispatch],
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
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3 sm:px-6">
        <h1 className="text-base font-semibold text-zinc-100">Agent Console</h1>
        <div className="flex items-center gap-2">
          <ToolsPopover enabled={enabledMcp} onChange={setEnabledMcp} />
          <button
            type="button"
            onClick={() => setMonitorOpen((o) => !o)}
            aria-pressed={monitorOpen}
            className="flex items-center gap-1.5 rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-200 hover:border-indigo-500 hover:bg-zinc-800"
          >
            <span>Monitor</span>
            {monitor.isActive && monitor.activeCount > 0 && (
              <span className="rounded bg-indigo-600 px-1 text-[10px] text-white">
                {monitor.activeCount}
              </span>
            )}
          </button>
          <span className="hidden text-xs text-zinc-500 sm:inline">
            {sessionId ? `session ${sessionId.slice(0, 8)}` : 'new session'}
          </span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 overflow-y-auto">
        <Transcript messages={messages} />
      </main>
      <Composer onSend={handleSend} onStop={handleStop} isStreaming={isStreaming} />
      <MonitorPanel open={monitorOpen} onClose={() => setMonitorOpen(false)} />
    </div>
  )
}

export default App
