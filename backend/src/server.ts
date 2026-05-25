import { mkdirSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import { query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'

const PORT = 3001
const SANDBOX_CWD = '/tmp/agent-sandbox'
const FRONTEND_ORIGIN = 'http://localhost:5173'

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
}

const app = new Hono()

app.use('/api/*', cors({ origin: FRONTEND_ORIGIN }))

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

  return streamSSE(c, async (stream) => {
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
          model: 'claude-sonnet-4-6',
          cwd: SANDBOX_CWD,
          settingSources: [],
          permissionMode: 'bypassPermissions',
          allowedTools: ['Read', 'Grep', 'Glob'],
          disallowedTools: ['Bash(rm *)', 'Bash(curl *)'],
          maxTurns: 20,
          ...(body.sessionId ? { resume: body.sessionId } : {}),
        },
      })) {
        await stream.writeSSE({
          event: msg.type,
          data: JSON.stringify(msg),
        })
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

serve({ fetch: app.fetch, port: PORT }, ({ port }) => {
  console.log(`Backend listening on http://localhost:${port}`)
  console.log(`  CORS origin: ${FRONTEND_ORIGIN}`)
  console.log(`  Sandbox cwd: ${SANDBOX_CWD}`)
})
