#!/usr/bin/env bash
# CI: bash demo-video/record.sh  (repo root; env OPENROUTER_API_KEY, LLM_MODEL, LLM_BUDGET_USD for the eval step)
# Eval report first (so the Evaluation page shows the real-model run), then the live web server, then the recording.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; DV="$ROOT/demo-video"; PORT=3111
mkdir -p "$DV/out"

# Fonts close to macOS: Inter + colour emoji
if command -v apt-get >/dev/null; then
  sudo apt-get update -qq && sudo apt-get install -y -qq fonts-inter fonts-noto-color-emoji ffmpeg >/dev/null && fc-cache -f
fi

cd "$ROOT/app"
pnpm install --frozen-lockfile
if [ -n "${OPENROUTER_API_KEY:-}" ]; then
  pnpm eval --provider openrouter --repeat 1 || echo "eval exited non-zero (tolerated)"
fi

LLM_BUDGET_USD=0.15 PORT=$PORT node_modules/.bin/tsx src/web/server.ts > "$DV/out/server.log" 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null; pkill -P $SERVER 2>/dev/null; true' EXIT
for i in $(seq 1 60); do curl -fsS "http://localhost:$PORT/api/info" >/dev/null 2>&1 && break; sleep 1; done
curl -fsS "http://localhost:$PORT/api/info" | head -c 300; echo

cd "$DV"
npm install --no-audit --no-fund
BASE_URL="http://localhost:$PORT" node record.cjs
RC=$?
cp "$DV/out/server.log" "$DV/out/server.log.keep" 2>/dev/null || true
exit $RC
