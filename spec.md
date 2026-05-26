# agent-project — spec

Living document. Update whenever scope, stack, contract, or status changes.

## Goal

A web frontend + Node backend for an agentic research tool. The user types a command; the backend runs Claude via the Agent SDK against a sandbox cwd and streams agent events back over SSE; the UI displays the conversation, surfaces a download link for any file the agent writes, and exposes a developer-style monitor over the same stream. The user can toggle MCP servers per query from a settings popover.

## Stack

### Frontend (`frontend/`)
- Vite 7 + React 19 + TypeScript
- Tailwind CSS v4 (via `@tailwindcss/vite`), dark theme only
- SSE consumed with `@microsoft/fetch-event-source` (needs POST; native `EventSource` doesn't)
- Markdown rendering via `react-markdown` for assistant messages
- Vitest 3 + Testing Library + jsdom 25
- Vite dev server binds `host: true` (LAN-reachable) and proxies `/api/*` → `http://localhost:3001`

### Backend (`backend/`)
- Node + TypeScript (run with `tsx`, ESM)
- Hono + `@hono/node-server` for HTTP and SSE (`hono/streaming` `streamSSE`)
- `@anthropic-ai/claude-agent-sdk` (the *Agent* SDK — not `@anthropic-ai/sdk`)
- No DB, no auth

### Pinned-down-from-defaults (and why)

`create-vite` ships Vite 9 / Vitest 4 / jsdom 27. Two problems on this machine:
- Rolldown (Vite 9 / Vitest 4) has no `darwin-x64` prebuilt binary — this machine is Intel macOS.
- jsdom 27 pulls a CJS/ESM-incompatible `css-color` dep that crashes test startup.

Pinned: `vite@^7`, `vitest@^3`, `@vitejs/plugin-react@^4`, `jsdom@^25`. Do not upgrade past these without re-verifying on Intel macOS.

Node 20.18.3 is below Vite 7's preferred 20.19+. It works but warns; bump when convenient.

## URLs and origin

**All frontend API calls are origin-relative.** The frontend hits `/api/chat`, `/api/files/...`, `/api/mcp/servers`. Never `http://localhost:3001/...`. This is what makes the app work the same on the laptop, on a phone over WiFi, and in any future same-origin deploy. Do not introduce a `VITE_API_BASE_URL`-style env var.

Two layers make this work:
1. **Dev:** Vite proxies `/api` to `http://localhost:3001` (`server.proxy` in `vite.config.ts`).
2. **Direct LAN access (testing the backend directly from a LAN host):** backend CORS allows `http://localhost`, `127.0.0.1`, `10.*`, `192.168.*`, `172.16-31.*`, and `*.local` on any port. Credentials off.

## Frontend ↔ backend contract

### POST `/api/chat`

Request body:
```json
{
  "text": "string",
  "sessionId": "optional string from a prior turn",
  "enabledMcpServers": ["tavily", ...]
}
```

`enabledMcpServers` is intersected server-side with the registry and dropped if unavailable. Surviving entries are added both to the SDK's `mcpServers` map and to `allowedTools` as `mcp__<id>__*`.

Response: `text/event-stream`. Three classes of event:
- **`session_info`** (backend-emitted, first event of every stream): `{model, cwd, activeMcpServers, allowedTools}`. The monitor uses this to render its session header.
- **SDK pass-through** — every `SDKMessage` is forwarded verbatim as one SSE event named by `msg.type` (`system`, `assistant`, `user`, `result`, `stream_event`, …).
- **`file_written`** (backend-emitted, after each `assistant` / `result` if the sandbox changed): `{name, size, url: "/api/files/<name>"}`.
- **`error`** (server-emitted on exceptions) + **`done`** (sentinel, last event).

Events the chat UI reads:
- `system` (`subtype: "init"`) — `data.session_id` is captured and echoed back on the next request.
- `assistant` — walk `data.message.content[]`:
  - `block.type === "text"` → append `block.text` to the streaming assistant bubble
  - `block.type === "tool_use"` → render a `_used <block.name>_` line (markdown italic, no emoji)
- `file_written` → push to current assistant message's `files[]`, rendered as a download chip
- `result` (`subtype: "success" | "error_*"`) → finalize the assistant message
- `error` → surface inline on the message
- `done` → close the stream

Monitor receives **every** event verbatim via a raw-passthrough callback (`onRawEvent` on the chat handlers) and stores up to 500 in memory.

### GET `/api/files/:name`

Streams a sandbox file back as a download.
- `:name` validated with `^[A-Za-z0-9._-]+$` (no slashes, no `..`); else 400.
- Resolved path must live directly inside `/tmp/agent-sandbox`; else 400.
- 404 if missing or not a regular file.
- `Content-Type` inferred from extension; `Content-Disposition: attachment; filename="<name>"`.

### GET `/api/mcp/servers`

Returns the full registry with per-entry availability:
```json
[
  {
    "id": "tavily",
    "label": "Tavily Web Search",
    "description": "Agent-friendly web search and content extraction. ...",
    "available": false,
    "reason": "TAVILY_API_KEY not set"
  }
]
```
`reason` is omitted when `available: true`. Frontend disables the toggle and shows the reason in red when `available: false`.

### File detection

Backend snapshots `/tmp/agent-sandbox` (filename → `mtimeMs`) before the SDK loop, then re-snapshots after each `assistant` or `result` message and emits `file_written` for any new or mtime-changed file. Re-emits on subsequent rewrites (new mtime) but not on no-op re-snapshots.

### Always-save default

The system prompt instructs the agent to save anything substantive — research findings, summaries, tables, code, drafts — to a timestamped file in the cwd, even when the user didn't explicitly ask. Trivial back-and-forth (greetings, one-line factual answers) is exempt. The prompt also tells the agent to use bare relative filenames so it doesn't waste a turn discovering its cwd. Tweak `SYSTEM_PROMPT` in `backend/src/server.ts`.

### Agent SDK options (set on every call)

```ts
{
  model: 'claude-sonnet-4-6',
  cwd: '/tmp/agent-sandbox',
  settingSources: [],                          // hermetic — do NOT inherit ~/.claude
  permissionMode: 'bypassPermissions',
  systemPrompt: '<research-agent persona>',    // see SYSTEM_PROMPT in server.ts
  allowedTools: [
    'Read', 'Write', 'Edit', 'Glob', 'Grep',
    'WebSearch', 'WebFetch',
    'Bash(ls *)', 'Bash(cat *)',
    // plus 'mcp__<id>__*' for each active MCP server
  ],
  disallowedTools: ['Bash(rm *)', 'Bash(curl *)'],
  mcpServers,                                  // built from enabledMcpServers ∩ registry ∩ available
  maxTurns: 20,
  resume: sessionId,                           // only when present
}
```

**Confirmed gotcha: `allowedTools` does NOT restrict the toolset.** With `permissionMode: 'bypassPermissions'` everything is auto-approved, so the whitelist is effectively decorative — the agent retains access to all Claude Code tools (Bash unrestricted, Edit, Write, etc.). Our defenses are `disallowedTools` (denies specific Bash patterns) and the sandboxed `cwd`. To hard-restrict, set the `tools` option instead of `allowedTools` — left as-is for v1.

User message yielded to the SDK (streaming-input shape):
```ts
{ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, session_id: sessionId ?? '' }
```
SDK types mark `session_id` as required even on a brand-new conversation; we pass `''` for new ones.

## MCP servers

Registry lives at `backend/src/mcp-registry.ts` — a single source of truth, keyed by short ID. Each entry has `label`, `description`, `config` (the stdio MCP config), `toolPrefix`, and `requiresEnv`. `isAvailable(id)` reports whether all required env vars are set.

Seeded with **Tavily** as the working example. To add a new server, copy the comment block at the top of the file and fill in the four fields — no other code changes needed; the chat handler picks it up via `MCP_REGISTRY`.

Per-request flow:
1. Frontend sends `enabledMcpServers: string[]` in the chat body.
2. Backend intersects with the registry and drops any whose `requiresEnv` aren't set.
3. Surviving entries are added to the SDK's `mcpServers` map and their tool prefixes appended to `allowedTools`.
4. The first SSE event is `session_info` so the monitor and any future logging know what's actually active.

## Monitor panel

A right-side drawer on wide viewports (≥ md), bottom drawer on narrow. Collapsed by default. Toggle in the header shows a small badge with the per-query event count while a stream is active.

Two zones:
- **Session header (sticky):** rendered once `session_info` arrives. Shows model, cwd, active MCP servers (chips), session id (click to copy). Below it, a small strip of running totals — turns / tokens / cost — updated from the `result` event.
- **Event log (scrollable, capped at 500):** one card per SDK message. Layout: `[HH:MM:SS.mmm] [type chip] [summary] [▸ expand]`. Type chips: `system`/`session_info`=gray, `assistant`=blue, `user`=green, `result`=purple (red when `is_error`), `file_written`=amber, `error`=red. Auto-scrolls unless the user has scrolled up (50px threshold). Clicking the chevron reveals the raw JSON of the event in a `<pre>` (max 300px, internal scroll).

Type-aware summaries (with emoji per spec — note this is the one place in the UI where emoji are intentional; see [[feedback-no-emoji]]):
- `session_info`: "session started · model=X · N MCP servers connected"
- `system`/init: "init · model=X · N MCP servers connected"
- `assistant` text block: first ~80 chars
- `assistant` tool_use block: `🔧 ToolName(firstKey=value)` — one line per tool_use block within the card
- `user` tool_result: `↳ result · {chars} chars` or `↳ error` if `is_error`
- `result` success: `✓ done · {num_turns} turns · ${cost} · {duration_ms}ms`
- `result` error: `✗ error: {subtype}`
- `file_written`: `📄 wrote {name} ({size} bytes)`
- anything else: the raw event name

The monitor consumes the **same** SSE stream as the chat via the `onRawEvent` callback on `ChatStreamHandlers` — there's no second connection. The log clears on each new query (`monitorDispatch({ type: 'newQuery' })`), session header preserved until the next `session_info`.

## Env vars

### Frontend
- `VITE_MOCK=1` — bypass the network; `mockStream` drives the same handler callbacks AND emits realistic raw events so the monitor is exercisable.

### Backend
- `ANTHROPIC_API_KEY` — required. Server exits with a clear message if missing.
- `TAVILY_API_KEY` — optional, required only when the user toggles Tavily on. The `/api/mcp/servers` endpoint reports unavailability with this name in the reason.
- Template in `backend/.env.example`.

## File layout

```
frontend/src/
  App.tsx                          # state + header buttons + Monitor drawer
  main.tsx                         # wraps App in MonitorProvider
  types.ts                         # Message, FileRef, Role, MessageStatus
  index.css                        # Tailwind import + dark baseline
  lib/
    api.ts                         # streamChat() + dispatch() + mockStream()
    api.test.ts
    mcp.ts                         # fetchMcpServers + loadEnabledMcp/saveEnabledMcp
    mcp.test.ts
  state/
    monitor.ts                     # reducer + types
    monitor.test.ts
    MonitorContext.tsx             # provider + useMonitor hook
  components/
    Composer.tsx                   # textarea + Send/Stop
    Composer.test.tsx
    Message.tsx                    # markdown + file chips + inline error
    Message.test.tsx
    Transcript.tsx                 # scrolling list
    ToolsPopover.tsx               # gear button + MCP toggle list
    ToolsPopover.test.tsx
    MonitorPanel.tsx               # drawer + session header + event log
    MonitorPanel.test.tsx
  test/setup.ts

frontend/vite.config.ts            # host:true + proxy /api -> :3001

backend/
  src/server.ts                    # Hono app: POST /api/chat, GET /api/files/:name, GET /api/mcp/servers
  src/mcp-registry.ts              # MCP_REGISTRY + isAvailable() + how-to-add-a-server doc
  scripts/smoke.sh                 # boots server + curls + shuts down; npm run smoke
  tsconfig.json
  package.json
  .env.example                     # ANTHROPIC_API_KEY=
```

## Commands

### Frontend
- `npm --prefix frontend run dev` — dev server, LAN-reachable on `:5173` (Vite prints the Network URL)
- `npm --prefix frontend test` — run unit tests once
- `npm --prefix frontend run build` — typecheck + production build

### Backend
- `cp backend/.env.example backend/.env` then fill in `ANTHROPIC_API_KEY` (and optionally `TAVILY_API_KEY`)
- `npm --prefix backend run dev` — `tsx watch src/server.ts`, listens on `:3001`
- `npm --prefix backend run smoke` — boots server, POSTs `"list files in cwd"` to `/api/chat`, streams the SSE output, then shuts down. Optional arg overrides the prompt: `npm --prefix backend run smoke -- "your prompt"`.

## LAN / phone access

`host: true` makes Vite bind on all interfaces; the Network URL it prints (e.g. `http://192.168.1.42:5173`) is what you open on the phone. The phone hits Vite, which proxies `/api/*` to the backend on the same laptop — so the phone never talks to the backend directly. Monitor renders as a bottom drawer on narrow viewports.

If the phone can't reach the dev server, the most likely culprit is the **laptop's firewall blocking inbound :5173** (macOS System Settings → Network → Firewall → Options). Not something the app can work around — open the port, or temporarily disable the firewall for testing.

## Status

- [x] Frontend scaffolded, dark theme, Tailwind wired
- [x] Chat-style UI: Composer, Transcript, Message (markdown), Stop button
- [x] SSE client (`streamChat`) with session-resume + mock mode
- [x] Backend: Hono on `:3001`, SSE bridge to Agent SDK, hermetic options
- [x] Web tools (WebSearch/WebFetch) + research systemPrompt + always-save default
- [x] File-write detection → `file_written` SSE event
- [x] `GET /api/files/:name` with path-traversal defense
- [x] Origin-relative URLs end-to-end; Vite proxy; CORS widened for LAN
- [x] Frontend renders download chips for emitted files
- [x] MCP registry + `GET /api/mcp/servers` + Tavily seed entry
- [x] Tools popover in header with persisted per-user toggles
- [x] Monitor panel: session header + event log + per-event raw JSON
- [x] 47 frontend unit tests passing; production build clean

## Out of scope (v1, call out before adding)

- Auth, persistent conversation storage beyond in-memory session id
- Multiple chats, file uploads, light theme
- Backend unit tests
- More MCP servers in the registry beyond Tavily (the registry pattern is the deliverable)
- Persisting monitor logs to disk or to the backend
- A separate `/api/settings` endpoint (enabled MCP servers travel inside the chat body)
- File listing endpoint (frontend only needs SSE-emitted chips)
- `VITE_API_BASE_URL` env var
- Tunnel/ngrok (LAN is enough)
- Charts/aggregations in the monitor (the event log + small totals strip are the whole product)

## Conventions

- Keep `spec.md` in sync with reality. Update the relevant section in the same change.
- No backwards-compat shims while the project is early-stage — just change the code.
- No emoji in UI/code/commits unless explicitly asked. The monitor panel's row glyphs (🔧 / 📄 / ✓ / ✗ / ↳) are the explicit exception — they aid at-a-glance scanning in a developer-facing view and the user confirmed.
