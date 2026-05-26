export interface McpServerInfo {
  id: string
  label: string
  description: string
  available: boolean
  reason?: string
}

export async function fetchMcpServers(): Promise<McpServerInfo[]> {
  try {
    const res = await fetch('/api/mcp/servers')
    if (!res.ok) return []
    const data = await res.json()
    return Array.isArray(data) ? (data as McpServerInfo[]) : []
  } catch {
    return []
  }
}

const LS_KEY = 'enabledMcpServers'

export function loadEnabledMcp(): string[] {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : []
  } catch {
    return []
  }
}

export function saveEnabledMcp(ids: string[]): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(ids))
  } catch {
    // localStorage unavailable / quota — drop silently
  }
}
