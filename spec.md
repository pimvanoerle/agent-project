# duvo-project — spec

Living document. Update whenever scope, stack, contract, or status changes.

## Goal

A web frontend for an agentic tool. The user types a command; the backend runs an agent and streams text back; the UI displays the conversation. Backend will be built later.

## Stack

- **Frontend:** Vite 7 + React 19 + TypeScript, in `frontend/`
- **Styling:** Tailwind CSS v4 (via `@tailwindcss/vite`), dark theme only
- **Streaming:** `@microsoft/fetch-event-source` (POST + SSE)
- **Markdown:** `react-markdown` for assistant messages (user messages render as plain text)
- **Tests:** Vitest 3 + Testing Library + jsdom 25

### Pinned-down-from-defaults (and why)

`create-vite` ships Vite 9 / Vitest 4 / jsdom 27. Two problems on this machine:
- Rolldown (Vite 9 / Vitest 4) has no `darwin-x64` prebuilt binary — this machine is Intel macOS.
- jsdom 27 pulls a CJS/ESM-incompatible `css-color` dep that crashes test startup.

Pinned: `vite@^7`, `vitest@^3`, `@vitejs/plugin-react@^4`, `jsdom@^25`. Do not upgrade past these without re-verifying on Intel macOS.

Node 20.18.3 is below Vite 7's preferred 20.19+. It works but warns; bump when convenient.

## Frontend ↔ backend contract

Frontend POSTs to `VITE_API_URL` (default `http://localhost:8000/chat`):

```json
{ "prompt": "string", "history": [{ "id", "role", "content", "status" }] }
```

Backend responds with `text/event-stream`:

- `event: token\ndata: {"text":"..."}\n\n` — append text to in-flight assistant message
- `event: done\ndata: {}\n\n` — mark message complete
- `event: error\ndata: {"message":"..."}\n\n` — surface inline error on the message

Client uses `AbortController` for the Stop button — aborted requests don't surface as errors.

## Env vars

- `VITE_API_URL` — backend endpoint. Default `http://localhost:8000/chat`.
- `VITE_MOCK=1` — bypass the network; stream a canned markdown reply from `mockStream` in `src/lib/api.ts`. Lets the UI be developed before the backend exists.

## File layout (frontend)

```
frontend/src/
  App.tsx                  # state: messages, isStreaming, AbortController
  types.ts                 # Message, Role, MessageStatus
  index.css                # Tailwind import + dark baseline
  lib/
    api.ts                 # sendCommand(), liveStream(), mockStream()
    api.test.ts
  components/
    Composer.tsx           # textarea + Send/Stop; Enter sends, Shift+Enter newline
    Composer.test.tsx
    Message.tsx            # markdown for assistant, plain for user, inline error
    Message.test.tsx
    Transcript.tsx         # scrolling list, auto-scrolls on new messages
  test/setup.ts            # jest-dom matchers
```

## Commands

- `npm --prefix frontend run dev` — dev server (add `VITE_MOCK=1` to use the mock backend)
- `npm --prefix frontend test` — run unit tests once
- `npm --prefix frontend run test:watch` — watch mode
- `npm --prefix frontend run build` — typecheck + production build

## Status

- [x] Frontend scaffolded, dark theme, Tailwind wired
- [x] Chat-style UI: Composer, Transcript, Message (markdown), Stop button
- [x] SSE client (`sendCommand`) with mock mode
- [x] 9 unit tests passing; production build clean
- [ ] Backend service implementing the SSE contract above
- [ ] Wire real backend, drop `VITE_MOCK` for normal dev

## Out of scope (v1, call out before adding)

Auth, conversation persistence, multiple chats, file uploads, tool-call visualization, light theme.

## Conventions

- Keep `spec.md` in sync with reality. If you change the contract, the stack, or the file layout, update the relevant section in the same change.
- No backwards-compat shims while the project is pre-backend — just change the code.
