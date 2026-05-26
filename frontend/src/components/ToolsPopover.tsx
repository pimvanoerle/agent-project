import { useEffect, useRef, useState } from 'react'
import { fetchMcpServers, type McpServerInfo } from '../lib/mcp'

interface Props {
  enabled: string[]
  onChange: (next: string[]) => void
}

export function ToolsPopover({ enabled, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const [servers, setServers] = useState<McpServerInfo[]>([])
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    fetchMcpServers().then(setServers)
  }, [])

  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = (id: string) => {
    const next = enabled.includes(id) ? enabled.filter((x) => x !== id) : [...enabled, id]
    onChange(next)
  }

  const enabledCount = servers.filter((s) => enabled.includes(s.id)).length

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Tools"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-200 hover:border-indigo-500 hover:bg-zinc-800"
      >
        <span aria-hidden="true">⚙︎</span>
        <span>Tools</span>
        {enabledCount > 0 && (
          <span className="rounded bg-indigo-600 px-1 text-[10px] text-white">
            {enabledCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="MCP tool servers"
          className="absolute right-0 top-full z-40 mt-2 w-80 rounded-xl border border-zinc-700 bg-zinc-900 p-3 shadow-2xl"
        >
          <h3 className="mb-2 text-[10px] uppercase tracking-wide text-zinc-500">
            MCP tool servers
          </h3>
          {servers.length === 0 ? (
            <p className="text-xs text-zinc-500">No MCP servers registered.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {servers.map((s) => {
                const checked = enabled.includes(s.id)
                return (
                  <li key={s.id} className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm text-zinc-100">{s.label}</div>
                      <div className="text-xs text-zinc-500">{s.description}</div>
                      {!s.available && (
                        <div
                          data-testid={`mcp-reason-${s.id}`}
                          className="mt-1 text-xs text-red-400"
                        >
                          {s.reason ?? 'unavailable'}
                        </div>
                      )}
                    </div>
                    <Toggle
                      checked={checked}
                      disabled={!s.available}
                      onChange={() => toggle(s.id)}
                      label={s.label}
                    />
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

function Toggle({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean
  disabled: boolean
  onChange: () => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
        disabled
          ? 'cursor-not-allowed bg-zinc-700 opacity-40'
          : checked
            ? 'bg-indigo-500'
            : 'bg-zinc-700'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
          checked ? 'translate-x-4' : 'translate-x-0.5'
        }`}
      />
    </button>
  )
}
