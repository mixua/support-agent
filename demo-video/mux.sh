#!/usr/bin/env bash
# Mac: ./mux.sh [out-dir] [dest.mp4]   (run `node measure.cjs` first if narration text changed)
set -euo pipefail
export PATH="$HOME/.nvm/versions/node/v22.23.5/bin:/usr/local/bin:$PATH"
OUT="$(cd "${1:-out}" && pwd)"; DEST="${2:-/Users/alexmedvid/Documents/mixua/support-agent-demo-live.mp4}"
cd "$(dirname "$0")"
node mux.cjs "$OUT" "$DEST"
