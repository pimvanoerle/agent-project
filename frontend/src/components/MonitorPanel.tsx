import { useEffect, useRef, useState } from 'react'
import { useMonitor } from '../state/MonitorContext'
import type { MonitorEvent, SessionInfo, Totals } from '../state/monitor'

interface Props {
  open: boolean
  onClose: () => void
}

export function MonitorPanel({ open, onClose }: Props) {
  const { state } = useMonitor()
  const logRef = useRef<HTMLDivElement>(null)
  const [autoScroll, setAutoScroll] = useState(true)

  useEffect(() => {
    if (!autoScroll || !logRef.current) return
    logRef.current.scrollTop = logRef.current.scrollHeight
  }, [state.events.length, autoScroll])

  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 50
    setAutoScroll(nearBottom)
  }

  return (
    <>
      {open && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
        />
      )}
      <aside
        data-testid="monitor-panel"
        aria-hidden={!open}
        className={`fixed z-40 flex flex-col border-zinc-800 bg-zinc-950 transition-transform
          inset-x-0 bottom-0 h-[70vh] border-t
          md:inset-y-0 md:right-0 md:left-auto md:h-auto md:w-[460px] md:border-l md:border-t-0
          ${open ? 'translate-y-0 md:translate-x-0' : 'translate-y-full md:translate-y-0 md:translate-x-full'}`}
      >
        <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <h2 className="text-sm font-semibold text-zinc-100">Monitor</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close monitor"
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            ×
          </button>
        </header>

        {state.session && <SessionBlock session={state.session} totals={state.totals} />}

        <div
          ref={logRef}
          onScroll={onScroll}
          className="flex-1 overflow-y-auto px-2 py-2"
        >
          {state.events.length === 0 ? (
            <p className="p-4 text-xs text-zinc-500">
              No events yet. Send a prompt to start.
            </p>
          ) : (
            state.events.map((ev) => <EventCard key={ev.id} event={ev} />)
          )}
        </div>
      </aside>
    </>
  )
}

function SessionBlock({ session, totals }: { session: SessionInfo; totals: Totals }) {
  const [copied, setCopied] = useState(false)
  const sid = session.sessionId ?? ''

  const copy = async () => {
    if (!sid) return
    try {
      await navigator.clipboard.writeText(sid)
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    } catch {
      // ignore
    }
  }

  return (
    <div className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950/95 px-4 py-3 backdrop-blur">
      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <span className="text-zinc-500">model</span>
        <span className="font-mono text-zinc-200">{session.model || '—'}</span>
        <span className="text-zinc-500">cwd</span>
        <span className="truncate font-mono text-zinc-200">{session.cwd || '—'}</span>
        <span className="text-zinc-500">session</span>
        <span className="flex items-center gap-2">
          {sid ? (
            <button
              type="button"
              onClick={copy}
              title="Copy session id"
              className="font-mono text-zinc-200 hover:text-indigo-400"
            >
              {sid.slice(0, 8)}…
            </button>
          ) : (
            <span className="text-zinc-500">—</span>
          )}
          {copied && <span className="text-[10px] text-indigo-400">copied</span>}
        </span>
        <span className="text-zinc-500">mcp</span>
        <span className="flex flex-wrap gap-1">
          {session.activeMcpServers.length === 0 ? (
            <span className="text-zinc-500">none</span>
          ) : (
            session.activeMcpServers.map((id) => (
              <span
                key={id}
                className="rounded bg-amber-900/40 px-1.5 py-0.5 text-[10px] text-amber-300"
              >
                {id}
              </span>
            ))
          )}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap gap-3 border-t border-zinc-800 pt-2 text-[11px] text-zinc-400">
        <span>
          turns <span className="font-mono text-zinc-200">{totals.turns}</span>
        </span>
        <span>
          tokens{' '}
          <span className="font-mono text-zinc-200">
            {(totals.inputTokens + totals.outputTokens).toLocaleString()}
          </span>
        </span>
        <span>
          cost <span className="font-mono text-zinc-200">${totals.costUsd.toFixed(4)}</span>
        </span>
      </div>
    </div>
  )
}

function EventCard({ event }: { event: MonitorEvent }) {
  const [expanded, setExpanded] = useState(false)
  const chip = chipFor(event)
  const lines = summarizeLines(event)

  return (
    <div
      data-testid="monitor-event"
      className="mb-1 rounded border border-zinc-800 bg-zinc-900/60 px-2 py-1.5"
    >
      <div className="flex items-baseline gap-2">
        <span className="shrink-0 font-mono text-[10px] text-zinc-500">
          {fmtTime(event.ts)}
        </span>
        <span
          className={`shrink-0 rounded px-1.5 text-[10px] uppercase ${chip.bg} ${chip.fg}`}
        >
          {chip.label}
        </span>
        <span className="min-w-0 flex-1 truncate text-xs text-zinc-300">{lines[0] ?? ''}</span>
        <button
          type="button"
          onClick={() => setExpanded((x) => !x)}
          aria-label={expanded ? 'Collapse event' : 'Expand event'}
          className="shrink-0 text-xs text-zinc-500 hover:text-zinc-100"
        >
          {expanded ? '▾' : '▸'}
        </button>
      </div>
      {lines.length > 1 && (
        <ul className="mt-0.5 pl-[88px] text-xs text-zinc-400">
          {lines.slice(1).map((l, i) => (
            <li key={i} className="truncate">
              {l}
            </li>
          ))}
        </ul>
      )}
      {expanded && (
        <pre className="mt-1.5 max-h-[300px] overflow-auto whitespace-pre-wrap break-all rounded bg-zinc-950 p-2 font-mono text-[10px] text-zinc-300">
          {safeStringify(event.data)}
        </pre>
      )}
    </div>
  )
}

export function fmtTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
}

interface Chip {
  label: string
  bg: string
  fg: string
}

export function chipFor(ev: MonitorEvent): Chip {
  switch (ev.name) {
    case 'session_info':
    case 'system':
      return { label: ev.name, bg: 'bg-zinc-700', fg: 'text-zinc-200' }
    case 'assistant':
      return { label: 'assistant', bg: 'bg-blue-800', fg: 'text-blue-100' }
    case 'user':
      return { label: 'user', bg: 'bg-green-800', fg: 'text-green-100' }
    case 'result': {
      const d = ev.data as { is_error?: boolean; subtype?: string } | null
      if (d?.is_error || d?.subtype?.startsWith('error')) {
        return { label: 'result', bg: 'bg-red-800', fg: 'text-red-100' }
      }
      return { label: 'result', bg: 'bg-purple-800', fg: 'text-purple-100' }
    }
    case 'file_written':
      return { label: 'file', bg: 'bg-amber-700', fg: 'text-amber-100' }
    case 'error':
      return { label: 'error', bg: 'bg-red-800', fg: 'text-red-100' }
    default:
      return { label: ev.name, bg: 'bg-zinc-700', fg: 'text-zinc-200' }
  }
}

// Returns one or more summary lines for an event. Multiple lines are
// used for assistant messages with multiple blocks (one per tool_use /
// text block) — matching the spec's "one row per tool_use block".
export function summarizeLines(ev: MonitorEvent): string[] {
  const data = ev.data as Record<string, unknown> | null
  switch (ev.name) {
    case 'session_info': {
      const d = data as { model?: string; activeMcpServers?: string[] } | null
      const count = d?.activeMcpServers?.length ?? 0
      return [
        `session started · model=${d?.model ?? '?'} · ${count} MCP server${count === 1 ? '' : 's'} connected`,
      ]
    }
    case 'system': {
      const d = data as { subtype?: string; model?: string; mcp_servers?: unknown[] } | null
      const count = Array.isArray(d?.mcp_servers) ? d!.mcp_servers!.length : 0
      return [
        `${d?.subtype ?? 'init'} · model=${d?.model ?? '?'} · ${count} MCP server${count === 1 ? '' : 's'} connected`,
      ]
    }
    case 'assistant': {
      const blocks =
        (data?.message as { content?: Array<Record<string, unknown>> } | undefined)?.content ??
        []
      const out: string[] = []
      for (const b of blocks) {
        if (b.type === 'text' && typeof b.text === 'string') {
          const t = b.text.replace(/\s+/g, ' ').trim()
          out.push(t.length > 80 ? `${t.slice(0, 80)}…` : t)
        } else if (b.type === 'tool_use' && typeof b.name === 'string') {
          const input = (b.input ?? {}) as Record<string, unknown>
          const firstKey = Object.keys(input)[0]
          let arg = ''
          if (firstKey) {
            const v = String(input[firstKey])
            arg = `${firstKey}=${v.length > 40 ? `${v.slice(0, 40)}…` : v}`
          }
          out.push(`🔧 ${b.name}(${arg})`)
        }
      }
      return out.length ? out : ['assistant message']
    }
    case 'user': {
      const blocks =
        (data?.message as { content?: Array<Record<string, unknown>> } | undefined)?.content ??
        []
      const out: string[] = []
      for (const b of blocks) {
        if (b.type === 'tool_result') {
          if (b.is_error) {
            out.push('↳ error')
          } else {
            const text =
              typeof b.content === 'string' ? b.content : safeStringify(b.content)
            out.push(`↳ result · ${text.length} chars`)
          }
        }
      }
      return out.length ? out : ['user message']
    }
    case 'result': {
      const d = data as
        | {
            subtype?: string
            is_error?: boolean
            num_turns?: number
            total_cost_usd?: number
            duration_ms?: number
          }
        | null
      if (d?.is_error) return [`✗ error: ${d.subtype ?? 'unknown'}`]
      const cost = (d?.total_cost_usd ?? 0).toFixed(4)
      return [`✓ done · ${d?.num_turns ?? 0} turns · $${cost} · ${d?.duration_ms ?? 0}ms`]
    }
    case 'file_written': {
      const d = data as { name?: string; size?: number } | null
      return [`📄 wrote ${d?.name ?? 'file'} (${d?.size ?? 0} bytes)`]
    }
    case 'error': {
      const d = data as { message?: string } | null
      return [d?.message ?? 'error']
    }
    default:
      return [ev.name]
  }
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}
