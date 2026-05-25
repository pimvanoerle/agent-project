# agent-project — spec

Living document. Update whenever scope, stack, contract, or status changes.

## Goal

A web frontend + Node backend for an agentic research tool. The user types a command; the backend runs Claude via the Agent SDK against a sandbox cwd and streams agent events back over SSE; the UI displays the conversation and surfaces a download link for any file the agent writes. The frontend must be reachable from a phone on the same WiFi so generated files can be downloaded to another device.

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
- No DB, no auth, no MCP servers (built-in WebSearch/WebFetch are sufficient for now)

### Pinned-down-from-defaults (and why)

`create-vite` ships Vite 9 / Vitest 4 / jsdom 27. Two problems on this machine:
- Rolldown (Vite 9 / Vitest 4) has no `darwin-x64` prebuilt binary — this machine is Intel macOS.
- jsdom 27 pulls a CJS/ESM-incompatible `css-color` dep that crashes test startup.

Pinned: `vite@^7`, `vitest@^3`, `@vitejs/plugin-react@^4`, `jsdom@^25`. Do not upgrade past these without re-verifying on Intel macOS.

Node 20.18.3 is below Vite 7's preferred 20.19+. It works but warns; bump when convenient.

## URLs and origin

**All frontend API calls are origin-relative.** The frontend hits `/api/chat` and `/api/files/...`, never `http://localhost:3001/...`. This is what makes the app work the same on the laptop, on a phone over WiFi, and in any future same-origin deploy. Do not introduce a `VITE_API_BASE_URL`-style env var — if we ever split origins, add it then.

Two layers make this work:
1. **Dev:** Vite proxies `/api` to `http://localhost:3001` (`server.proxy` in `vite.config.ts`).
2. **Direct LAN access (testing the backend directly from a LAN host):** backend CORS allows `http://localhost`, `127.0.0.1`, `10.*`, `192.168.*`, `172.16-31.*`, and `*.local` on any port. Credentials off.

## Frontend ↔ backend contract

### POST `/api/chat`

Request body:
```json
{ "text": "string", "sessionId": "optional string from a prior turn" }
```

Response: `text/event-stream`. Each SDK message from the Agent SDK is forwarded **verbatim** as one SSE event named by `msg.type`. The backend also emits two of its own events:
- `file_written` — see below.
- `done` — sentinel as the last event.

Events the frontend reads:
- `system` (`subtype: "init"`) — `data.session_id` is captured and echoed back on the next request.
- `assistant` — walk `data.message.content[]`:
  - `block.type === "text"` → append `block.text` to the streaming assistant bubble
  - `block.type === "tool_use"` → render a `_used <block.name>_` line (markdown italic, no emoji)
- `file_written` (backend-emitted, see "File detection" below):
  ```json
  { "name": "<basename>", "size": <bytes>, "url": "/api/files/<basename>" }
  ```
  Frontend pushes this to the current assistant message's `files[]`, rendered as a download chip.
- `result` (`subtype: "success" | "error_*"`) — finalize the assistant message.
- `error` (server-emitted on exceptions) — surface inline on the message.
- `done` — close the stream.

Client uses `AbortController` for the Stop button — aborted requests don't surface as errors.

### GET `/api/files/:name`

Streams a sandbox file back as a download.

- `:name` is validated with `^[A-Za-z0-9._-]+$` (no slashes, no `..`); else 400.
- Resolved path is required to live directly inside `/tmp/agent-sandbox` (defense in depth on top of the regex); else 400.
- 404 if the file doesn't exist or isn't a regular file.
- `Content-Type` inferred from extension (CSV/JSON/MD/HTML/PDF/PNG/… mapped, else `application/octet-stream`).
- `Content-Disposition: attachment; filename="<name>"`.

### File detection

The backend snapshots `/tmp/agent-sandbox` (filename → `mtimeMs`) before the SDK loop, then re-snapshots after each `assistant` or `result` message and emits `file_written` for any new or mtime-changed file. Re-emits on subsequent rewrites (new mtime) but not on no-op re-snapshots.

### Always-save default

The system prompt instructs the agent to save anything substantive — research findings, summaries, tables, code, drafts — to a timestamped file in the cwd, even when the user didn't explicitly ask. Trivial back-and-forth (greetings, one-line factual answers) is exempt. The prompt also tells the agent to use bare relative filenames so it doesn't waste a turn discovering its cwd. The system prompt is the contract for this behaviour — tweak `SYSTEM_PROMPT` in `backend/src/server.ts`.

### Agent SDK options (set on every call)

```ts
{
  model: 'claude-sonnet-4-6',
  cwd: '/tmp/agent-sandbox',
  settingSources: [],                          // hermetic — do NOT inherit ~/.claude
  permissionMode: 'bypassPermissions',
  systemPrompt: '<research-agent persona>',    // see SYSTEM_PROMPT in server.ts: always-save behaviour, file-format conventions, cwd hint
  allowedTools: [
    'Read', 'Write', 'Edit', 'Glob', 'Grep',
    'WebSearch', 'WebFetch',
    'Bash(ls *)', 'Bash(cat *)',
  ],
  disallowedTools: ['Bash(rm *)', 'Bash(curl *)'],
  // mcpServers: future home for MCP integrations (e.g. Tavily). See the
  // commented shape in src/server.ts. Built-in WebSearch/WebFetch are
  // sufficient for v1 so nothing is wired up yet.
  maxTurns: 20,
  resume: sessionId,  // only when present
}
```

**Confirmed gotcha: `allowedTools` does NOT restrict the toolset.** With `permissionMode: 'bypassPermissions'` everything is auto-approved, so the whitelist is effectively decorative — the agent retains access to all Claude Code tools (Bash unrestricted, Edit, Write, etc.). Our defenses are `disallowedTools` (denies specific Bash patterns) and the sandboxed `cwd`. To hard-restrict, set the `tools` option instead of `allowedTools` — left as-is for v1.

User message yielded to the SDK (streaming-input shape):
```ts
{ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, session_id: sessionId ?? '' }
```
SDK types mark `session_id` as required even on a brand-new conversation; we pass `''` for new ones.

## Env vars

### Frontend
- `VITE_MOCK=1` — bypass the network; `mockStream` drives the same handler callbacks. Useful for UI dev without the backend running.

### Backend
- `ANTHROPIC_API_KEY` — required. Server exits with a clear message if missing. Template in `backend/.env.example`.

## File layout

```
frontend/src/
  App.tsx                  # state: messages, sessionId, isStreaming, AbortController
  types.ts                 # Message, FileRef, Role, MessageStatus
  index.css                # Tailwind import + dark baseline
  lib/
    api.ts                 # streamChat() + dispatch() + mockStream()
    api.test.ts
  components/
    Composer.tsx           # textarea + Send/Stop; Enter sends, Shift+Enter newline
    Composer.test.tsx
    Message.tsx            # markdown for assistant, plain for user, file chips, error
    Message.test.tsx
    Transcript.tsx         # scrolling list, auto-scrolls on new messages
  test/setup.ts

frontend/vite.config.ts    # host:true + proxy /api -> :3001

backend/
  src/server.ts            # Hono app: POST /api/chat (SSE), GET /api/files/:name
  scripts/smoke.sh         # boots server + curls + shuts down; npm run smoke
  tsconfig.json
  package.json
  .env.example             # ANTHROPIC_API_KEY=
```

## Commands

### Frontend
- `npm --prefix frontend run dev` — dev server, LAN-reachable on `:5173` (Vite prints the Network URL on boot)
- `npm --prefix frontend test` — run unit tests once
- `npm --prefix frontend run build` — typecheck + production build

### Backend
- `cp backend/.env.example backend/.env` then fill in `ANTHROPIC_API_KEY`
- `npm --prefix backend run dev` — `tsx watch src/server.ts`, listens on `:3001`
- `npm --prefix backend run smoke` — boots server, POSTs `"list files in cwd"` to `/api/chat`, streams the SSE output, then shuts down. Optional arg overrides the prompt: `npm --prefix backend run smoke -- "your prompt"`.

## LAN / phone access

`host: true` makes Vite bind on all interfaces; the Network URL it prints (e.g. `http://192.168.1.42:5173`) is what you open on the phone. The phone hits Vite, which proxies `/api/*` to the backend on the same laptop — so the phone never talks to the backend directly.

If the phone can't reach the dev server, the most likely culprit is the **laptop's firewall blocking inbound :5173** (macOS System Settings → Network → Firewall → "Options…"). Not something the app can work around — open the port, or temporarily disable the firewall for testing.

## Status

- [x] Frontend scaffolded, dark theme, Tailwind wired
- [x] Chat-style UI: Composer, Transcript, Message (markdown), Stop button
- [x] SSE client (`streamChat`) with session-resume + mock mode
- [x] Backend: Hono on `:3001`, SSE bridge to Agent SDK, hermetic options
- [x] Web tools (WebSearch/WebFetch) + research systemPrompt
- [x] File-write detection → `file_written` SSE event
- [x] `GET /api/files/:name` download endpoint with path-traversal defense
- [x] Origin-relative URLs end-to-end; Vite proxy; CORS widened for LAN
- [x] Frontend renders download chips for emitted files
- [x] 20 frontend unit tests passing; production build clean

## Out of scope (v1, call out before adding)

- Auth, persistent conversation storage beyond in-memory session id
- Multiple chats, file uploads, light theme
- Backend unit tests
- Tavily / Brave / other MCP servers (built-in web tools cover the use case)
- File listing endpoint (frontend only needs SSE-emitted chips)
- `VITE_API_BASE_URL` env var (origin-relative + Vite proxy covers dev, LAN, and same-origin deploy)
- Tunnel/ngrok (LAN is enough)

## Conventions

- Keep `spec.md` in sync with reality. If you change the contract, the stack, or the file layout, update the relevant section in the same change.
- No backwards-compat shims while the project is early-stage — just change the code.
- No emoji in UI/code/commits unless the user explicitly asks for them.
