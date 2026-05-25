#!/usr/bin/env bash
# End-to-end smoke test for the /api/chat SSE bridge.
# Boots the server, POSTs one prompt, prints the raw SSE stream, shuts down.
#
# Usage:
#   bash backend/scripts/smoke.sh                 # default prompt
#   bash backend/scripts/smoke.sh "your prompt"   # custom prompt
#   npm --prefix backend run smoke -- "prompt"    # via npm

set -euo pipefail

PORT=3001
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT"

if [ ! -f .env ] || ! grep -q '^ANTHROPIC_API_KEY=.\+' .env; then
  echo "ERROR: backend/.env missing or ANTHROPIC_API_KEY is empty." >&2
  echo "Copy .env.example to .env and fill in your key." >&2
  exit 1
fi

PROMPT="${1:-list files in cwd}"
BODY=$(node -e 'process.stdout.write(JSON.stringify({text: process.argv[1]}))' "$PROMPT")

LOG=$(mktemp)
SERVER_PID=""
cleanup() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null || true
  rm -f "$LOG"
}
trap cleanup EXIT INT TERM

echo "Starting backend..." >&2
npm run start >"$LOG" 2>&1 &
SERVER_PID=$!

# Wait up to ~30s for the server to be ready.
for _ in $(seq 1 60); do
  if grep -q "Backend listening" "$LOG" 2>/dev/null; then break; fi
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "ERROR: server exited early. Log:" >&2
    cat "$LOG" >&2
    exit 1
  fi
  sleep 0.5
done

if ! grep -q "Backend listening" "$LOG"; then
  echo "ERROR: server did not become ready in time. Log:" >&2
  cat "$LOG" >&2
  exit 1
fi

echo "POST http://localhost:$PORT/api/chat" >&2
echo "Body: $BODY" >&2
echo "--- SSE stream ---" >&2

curl -sN -X POST "http://localhost:$PORT/api/chat" \
  -H "Content-Type: application/json" \
  -d "$BODY" \
  --max-time 120
