import { mkdirSync, statSync, readdirSync, existsSync } from 'node:fs'
import { stat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import { query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { MCP_REGISTRY, isAvailable, type McpServerEntry } from './mcp-registry.js'

const PORT = 3001
const MODEL = 'claude-sonnet-4-6'
const SANDBOX_CWD = '/tmp/agent-sandbox'

if (!process.env.ANTHROPIC_API_KEY) {
  console.error(
    'FATAL: ANTHROPIC_API_KEY is not set. Copy backend/.env.example to backend/.env and fill it in.',
  )
  process.exit(1)
}

mkdirSync(SANDBOX_CWD, { recursive: true })

interface ChatRequest {
  sessionId?: string
  text: string
  enabledMcpServers?: string[]
}

const BASE_ALLOWED_TOOLS = [
  'Read',
  'Write',
  'Edit',
  'Glob',
  'Grep',
  'WebSearch',
  'WebFetch',
  'Bash(ls *)',
  'Bash(cat *)',
]

function resolveActiveMcp(requested: string[] | undefined): Array<{
  id: string
  entry: McpServerEntry
}> {
  if (!Array.isArray(requested)) return []
  const out: Array<{ id: string; entry: McpServerEntry }> = []
  const seen = new Set<string>()
  for (const id of requested) {
    if (typeof id !== 'string' || seen.has(id)) continue
    seen.add(id)
    const entry = (MCP_REGISTRY as Record<string, McpServerEntry>)[id]
    if (!entry) continue
    if (!isAvailable(id).ok) continue
    out.push({ id, entry })
  }
  return out
}

// Snapshot of filename -> mtimeMs for the sandbox. Used to detect files
// the agent wrote (or rewrote) during a turn, so we can surface a
// download link to the frontend via the file_written SSE event.
function snapshotDir(dir: string): Map<string, number> {
  const out = new Map<string, number>()
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    try {
      const s = statSync(path.join(dir, name))
      if (s.isFile()) out.set(name, s.mtimeMs)
    } catch {
      // unreadable entry — skip
    }
  }
  return out
}

const SYSTEM_PROMPT = `You are a research agent that always preserves your work to a file so the user can download it.

Working directory: your cwd is already the sandbox the user can download from. Write files using bare relative filenames (e.g. \`ai-news-2026-05-25.csv\`). Never invent absolute paths like /home/user/... or /tmp/... — write to the current directory.

When asked to gather information from the web, use WebSearch to find sources, then WebFetch to read the most relevant ones.

Always-save rule: whenever you produce substantive information for the user — research findings, summaries, data tables, code, drafted content, anything the user might want to keep or share — also save it to a file in the working directory. Do this even if the user did not explicitly ask you to save. The only things you should NOT save are trivial back-and-forth: greetings, clarifying questions, one-line factual answers.

File conventions:
- Choose the format that fits the content: CSV for tabular data (RFC 4180 quoting, header row), JSON for structured records, Markdown for prose/summaries/notes, plain text only when no structure exists.
- Filenames are short, descriptive, and timestamped: \`ai-news-2026-05-25.csv\`, \`gpt6-summary-2026-05-25.md\`, \`competitors-2026-05-25.json\`.
- After saving, tell the user the filename in one sentence so they know which download chip is which.`

// Localhost + LAN-friendly CORS. Same-origin requests via the Vite proxy
// don't hit this at all; this is the safety net for direct LAN access
// (phone hitting http://192.168.x.x:5173 still reaches the backend via
// the proxy, but a developer curling :3001 from a LAN host also works).
const allowedOriginRegex =
  /^http:\/\/(localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|[A-Za-z0-9-]+\.local)(?::\d+)?$/

const app = new Hono()

app.use(
  '/api/*',
  cors({
    origin: (origin) => (allowedOriginRegex.test(origin) ? origin : null),
    credentials: false,
  }),
)

app.get('/api/mcp/servers', (c) => {
  const list = Object.entries(MCP_REGISTRY).map(([id, entry]) => {
    const av = isAvailable(id)
    return {
      id,
      label: entry.label,
      description: entry.description,
      available: av.ok,
      ...(av.ok ? {} : { reason: av.reason }),
    }
  })
  return c.json(list)
})

app.post('/api/chat', async (c) => {
  let body: ChatRequest
  try {
    body = await c.req.json<ChatRequest>()
  } catch {
    return c.json({ error: 'Invalid JSON' }, 400)
  }
  if (!body?.text || typeof body.text !== 'string') {
    return c.json({ error: "Missing 'text'" }, 400)
  }

  const activeMcp = resolveActiveMcp(body.enabledMcpServers)
  const mcpServers = Object.fromEntries(activeMcp.map(({ id, entry }) => [id, entry.config]))
  const allowedTools = [
    ...BASE_ALLOWED_TOOLS,
    ...activeMcp.map(({ id }) => `mcp__${id}__*`),
  ]

  return streamSSE(c, async (stream) => {
    await stream.writeSSE({
      event: 'session_info',
      data: JSON.stringify({
        model: MODEL,
        cwd: SANDBOX_CWD,
        activeMcpServers: activeMcp.map((m) => m.id),
        allowedTools,
      }),
    })

    let lastSnap = snapshotDir(SANDBOX_CWD)
    const emittedMtime = new Map<string, number>()

    const emitFileChanges = async () => {
      const now = snapshotDir(SANDBOX_CWD)
      for (const [name, mtime] of now) {
        if (lastSnap.get(name) === mtime) continue
        if (emittedMtime.get(name) === mtime) continue
        try {
          const s = await stat(path.join(SANDBOX_CWD, name))
          await stream.writeSSE({
            event: 'file_written',
            data: JSON.stringify({
              name,
              size: s.size,
              url: `/api/files/${encodeURIComponent(name)}`,
            }),
          })
          emittedMtime.set(name, mtime)
        } catch {
          // file disappeared between snapshot and stat — skip
        }
      }
      lastSnap = now
    }

    const userMessages = async function* (): AsyncIterable<SDKUserMessage> {
      yield {
        type: 'user',
        message: { role: 'user', content: body.text },
        parent_tool_use_id: null,
        session_id: body.sessionId ?? '',
      }
    }

    try {
      for await (const msg of query({
        prompt: userMessages(),
        options: {
          model: MODEL,
          cwd: SANDBOX_CWD,
          settingSources: [],
          permissionMode: 'bypassPermissions',
          systemPrompt: SYSTEM_PROMPT,
          allowedTools,
          disallowedTools: ['Bash(rm *)', 'Bash(curl *)'],
          mcpServers,
          maxTurns: 20,
          ...(body.sessionId ? { resume: body.sessionId } : {}),
        },
      })) {
        await stream.writeSSE({
          event: msg.type,
          data: JSON.stringify(msg),
        })
        if (msg.type === 'assistant' || msg.type === 'result') {
          await emitFileChanges()
        }
      }
    } catch (err) {
      await stream.writeSSE({
        event: 'error',
        data: JSON.stringify({
          message: err instanceof Error ? err.message : String(err),
        }),
      })
    } finally {
      await stream.writeSSE({ event: 'done', data: '{}' })
    }
  })
})

const SAFE_NAME = /^[A-Za-z0-9._-]+$/
const MIME: Record<string, string> = {
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
}

app.get('/api/files/:name', async (c) => {
  const name = c.req.param('name')
  if (!SAFE_NAME.test(name)) {
    return c.json({ error: 'Invalid filename' }, 400)
  }
  const resolved = path.resolve(SANDBOX_CWD, name)
  const sandboxResolved = path.resolve(SANDBOX_CWD)
  if (path.dirname(resolved) !== sandboxResolved) {
    return c.json({ error: 'Invalid path' }, 400)
  }

  let st
  try {
    st = await stat(resolved)
  } catch {
    return c.json({ error: 'Not found' }, 404)
  }
  if (!st.isFile()) {
    return c.json({ error: 'Not found' }, 404)
  }

  const ext = path.extname(name).toLowerCase()
  const ctype = MIME[ext] ?? 'application/octet-stream'
  const data = await readFile(resolved)

  c.header('Content-Type', ctype)
  c.header('Content-Length', String(st.size))
  c.header('Content-Disposition', `attachment; filename="${name}"`)
  return c.body(new Uint8Array(data))
})

serve({ fetch: app.fetch, port: PORT }, ({ port }) => {
  console.log(`Backend listening on http://localhost:${port}`)
  console.log(`  Sandbox cwd: ${SANDBOX_CWD}`)
  console.log(`  CORS: localhost + 10.* / 192.168.* / 172.16-31.* / *.local`)
})
