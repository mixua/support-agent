#!/usr/bin/env bash
# Installs the local voice (Kokoro, Apache 2.0, ~120 MB) into ~/.cache/demo-video. Safe to re-run.
set -euo pipefail
H="${DEMO_VIDEO_HOME:-$HOME/.cache/demo-video}"; mkdir -p "$H"; cd "$H"
URL=https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0
for f in kokoro-v1.0.int8.onnx voices-v1.0.bin; do [ -f "$f" ] || { curl -fL -o "$f.part" "$URL/$f" && mv "$f.part" "$f"; }; done
printf '%s\n' "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb  kokoro-v1.0.int8.onnx" "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d  voices-v1.0.bin" | shasum -a 256 -c -
PY="$(command -v python3.12 || command -v python3.11 || command -v python3.10 || command -v python3.13)"
[ -d venv ] || "$PY" -m venv venv
venv/bin/pip install -q kokoro-onnx==0.6.1 soundfile==0.14.0
command -v ffmpeg >/dev/null || echo "ffmpeg is missing: brew install ffmpeg / apt-get install ffmpeg"
echo "ready: $H"
