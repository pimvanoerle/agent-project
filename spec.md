# duvo-project — spec

Living document. Update whenever scope, stack, contract, or status changes.

## Goal

A web frontend + Node backend for an agentic tool. The user types a command; the backend runs Claude via the Agent SDK against a sandbox cwd and streams agent events back over SSE; the UI displays the conversation. Sessions are stateful — the frontend resumes them by passing the session id on every turn.

## Stack

### Frontend (`frontend/`)
- Vite 7 + React 19 + TypeScript
- Tailwind CSS v4 (via `@tailwindcss/vite`), dark theme only
- SSE consumed with `@microsoft/fetch-event-source` (needs POST, native `EventSource` doesn't)
- Markdown rendering via `react-markdown` for assistant messages
- Vitest 3 + Testing Library + jsdom 25

### Backend (`backend/`)
- Node + TypeScript (run with `tsx`, ESM)
- Hono + `@hono/node-server` for HTTP and SSE (`hono/streaming` `streamSSE`)
- `@anthropic-ai/claude-agent-sdk` (the *Agent* SDK — not `@anthropic-ai/sdk`)
- No DB, no auth, no abstractions beyond what's listed

### Pinned-down-from-defaults (and why)

`create-vite` ships Vite 9 / Vitest 4 / jsdom 27. Two problems on this machine:
- Rolldown (Vite 9 / Vitest 4) has no `darwin-x64` prebuilt binary — this machine is Intel macOS.
- jsdom 27 pulls a CJS/ESM-incompatible `css-color` dep that crashes test startup.

Pinned: `vite@^7`, `vitest@^3`, `@vitejs/plugin-react@^4`, `jsdom@^25`. Do not upgrade past these without re-verifying on Intel macOS.

Node 20.18.3 is below Vite 7's preferred 20.19+. It works but warns; bump when convenient.

## Frontend ↔ backend contract

Frontend POSTs to `VITE_API_URL` (default `http://localhost:3001/api/chat`):

```json
{ "text": "string", "sessionId": "optional string from a prior turn" }
```

Backend responds with `text/event-stream`. Each SDK message from the Agent SDK is forwarded **verbatim** as one SSE event:

- `event: <msg.type>` (e.g. `system`, `assistant`, `user`, `result`, `tool_use_progress`, …)
- `data: <JSON.stringify(msg)>`

Frontend cares about these specifically:
- `system` (`subtype: "init"`) — first event of a new session. `data.session_id` is the id the frontend stores and echoes back on the next request.
- `assistant` — walk `data.message.content[]`:
  - `block.type === "text"` → append `block.text` to the streaming assistant bubble
  - `block.type === "tool_use"` → render a compact `_used <block.name>_` line (plain markdown italic, no emoji)
- `result` (`subtype: "success" | "error_*"`) — finalize the assistant message
- `error` (server-emitted on exceptions) — surface inline on the message
- `done` — sentinel, last event; close the stream

Client uses `AbortController` for the Stop button — aborted requests don't surface as errors.

### Agent SDK options (set on every call)

```ts
{
  model: 'claude-sonnet-4-6',
  cwd: '/tmp/agent-sandbox',         // created on boot
  settingSources: [],                // hermetic — do NOT inherit ~/.claude
  permissionMode: 'bypassPermissions',
  allowedTools: ['Read', 'Grep', 'Glob'],
  disallowedTools: ['Bash(rm *)', 'Bash(curl *)'],
  maxTurns: 20,
  resume: sessionId,                 // only when present
}
```

**Confirmed gotcha: `allowedTools` does NOT restrict the toolset.** The smoke test made this concrete:
- The `system` init event listed every Claude Code tool available to the agent: `Task, TaskOutput, Bash, Glob, Grep, ExitPlanMode, Read, Edit, Write, NotebookEdit, WebFetch, TodoWrite, WebSearch, KillShell, AskUserQuestion, Skill, EnterPlanMode, LSP` — far beyond our `["Read", "Grep", "Glob"]` whitelist.
- Asked to "list files in cwd", the agent picked **Bash** (`ls`), not Read/Grep/Glob. `Bash` matches neither `Bash(rm *)` nor `Bash(curl *)`, so it ran.

`allowedTools` only auto-approves tools; with `permissionMode: 'bypassPermissions'` everything is already auto-approved, so the option is effectively a no-op. The real safety net here is `disallowedTools`. **For a hard whitelist, set the `tools` option** (e.g. `tools: ['Read','Grep','Glob']`) — that controls which tools are loaded, not just approved. We left this as-is for v1; tighten when the agent starts touching things we care about.

The user message yielded to the SDK is the streaming-input shape:
```ts
{ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, session_id: sessionId ?? '' }
```
SDK types mark `session_id` as required even on a brand-new conversation; we pass `''` for new ones.

## Env vars

### Frontend
- `VITE_API_URL` — backend endpoint. Default `http://localhost:3001/api/chat`.
- `VITE_MOCK=1` — bypass the network; `mockStream` drives the same handler callbacks. Useful for UI dev without the backend running.

### Backend
- `ANTHROPIC_API_KEY` — required. Server exits with a clear message if missing. Template in `backend/.env.example`.

## File layout

```
frontend/src/
  App.tsx                  # state: messages, sessionId, isStreaming, AbortController
  types.ts                 # Message, Role, MessageStatus
  index.css                # Tailwind import + dark baseline
  lib/
    api.ts                 # streamChat() + handler callbacks; mockStream()
    api.test.ts
  components/
    Composer.tsx           # textarea + Send/Stop; Enter sends, Shift+Enter newline
    Composer.test.tsx
    Message.tsx            # markdown for assistant, plain for user, inline error
    Message.test.tsx
    Transcript.tsx         # scrolling list, auto-scrolls on new messages
  test/setup.ts            # jest-dom matchers

backend/
  src/server.ts            # Hono app, /api/chat SSE bridge to the Agent SDK
  tsconfig.json
  package.json             # type: "module"
  .env.example             # ANTHROPIC_API_KEY=
```

## Commands

### Frontend
- `npm --prefix frontend run dev` — dev server (`VITE_MOCK=1` to skip backend)
- `npm --prefix frontend test` — run unit tests once
- `npm --prefix frontend run build` — typecheck + production build

### Backend
- `cp backend/.env.example backend/.env` then fill in `ANTHROPIC_API_KEY`
- `npm --prefix backend run dev` — `tsx watch src/server.ts`, listens on `:3001`
- `npm --prefix backend run smoke` — end-to-end check: boots the server, POSTs `"list files in cwd"` to `/api/chat`, streams the SSE output, then shuts the server down. Optional arg overrides the prompt: `npm --prefix backend run smoke -- "your prompt"`.

## Status

- [x] Frontend scaffolded, dark theme, Tailwind wired
- [x] Chat-style UI: Composer, Transcript, Message (markdown), Stop button
- [x] SSE client (`streamChat`) with session-resume + mock mode
- [x] Backend: Hono on `:3001`, SSE bridge to Agent SDK, hermetic options
- [x] Frontend wired to backend; sessionId captured & echoed each turn
- [x] Frontend unit tests passing (api dispatch + mock stream + components); production build clean
- [x] End-to-end smoke test verified against a real `ANTHROPIC_API_KEY` (see `backend/scripts/smoke.sh`)

## Out of scope (v1, call out before adding)

Auth, conversation persistence beyond in-memory session id, multiple chats, file uploads, light theme, backend tests.

## Conventions

- Keep `spec.md` in sync with reality. If you change the contract, the stack, or the file layout, update the relevant section in the same change.
- No backwards-compat shims while the project is early-stage — just change the code.
- No emoji in UI/code/commits unless the user explicitly asks for them.
