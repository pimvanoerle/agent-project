// Registry of MCP servers the user can toggle on/off per query.
//
// To add a new server:
//   newId: {
//     label: 'Human-readable name',
//     description: 'One-line tooltip',
//     config: { command: 'npx', args: ['-y', 'pkg@latest'], env: { KEY: process.env.KEY ?? '' } },
//     toolPrefix: 'newId',      // used to add mcp__newId__* to allowedTools
//     requiresEnv: ['KEY'],     // env vars whose absence marks the server unavailable
//   }

export interface McpServerEntry {
  label: string
  description: string
  config: { command: string; args: string[]; env?: Record<string, string> }
  toolPrefix: string
  requiresEnv: string[]
}

export const MCP_REGISTRY = {
  tavily: {
    label: 'Tavily Web Search',
    description:
      'Agent-friendly web search and content extraction. Better-ranked than built-in WebSearch for news.',
    config: {
      command: 'npx',
      args: ['-y', 'tavily-mcp@latest'],
      env: { TAVILY_API_KEY: process.env.TAVILY_API_KEY ?? '' },
    },
    toolPrefix: 'tavily',
    requiresEnv: ['TAVILY_API_KEY'],
  },
} as const satisfies Record<string, McpServerEntry>

export type McpServerId = keyof typeof MCP_REGISTRY

export function isAvailable(id: string): { ok: true } | { ok: false; reason: string } {
  const entry = (MCP_REGISTRY as Record<string, McpServerEntry>)[id]
  if (!entry) return { ok: false, reason: 'unknown server' }
  for (const name of entry.requiresEnv) {
    if (!process.env[name]) return { ok: false, reason: `${name} not set` }
  }
  return { ok: true }
}
