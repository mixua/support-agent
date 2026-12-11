#!/usr/bin/env bash
# Adds the Ukrainian voice (HolosTTS INT8, MIT, ~325 MB) to ~/.cache/demo-video. Run setup.sh first. Safe to re-run.
set -euo pipefail
H="${DEMO_VIDEO_HOME:-$HOME/.cache/demo-video}"; mkdir -p "$H/holos"; cd "$H/holos"
URL=https://huggingface.co/patriotyk/HolosTTS/resolve/5d40fbaa99e55ebd3359a161bc86728ffdbd5c5f/onnx-int8
for f in decoder.onnx encoder.onnx prosody.onnx voices.npz holos_onnx.json; do [ -f "$f" ] || { curl -fL -o "$f.part" "$URL/$f" && mv "$f.part" "$f"; }; done
shasum -a 256 -c - <<'SUMS'
e112001b5d1bb3849545e8df814cfdeb1060eabeb3e60e197e7d1c3cbbd925c3  decoder.onnx
1dbb302b305c57c40a77d08b512214fa1714561aba9dda188b45da2e79d1b1a9  encoder.onnx
2d2b33b32bf5584c837af24c4c8b4cf4f7a0370256ea72908a4cc3216d2f650c  prosody.onnx
5124ef2311e03c89228cc62ffdf8cefd88f8c07f0d8161063a03538af8f1b436  voices.npz
a9480fa95168180683d5502694227ffa6518743f3ef2352ae02aac46bb6c407d  holos_onnx.json
SUMS
# --no-deps: the package asks for onnxruntime 1.28, which has no Intel Mac build; 1.23 works.
"$H/venv/bin/pip" install -q huggingface-hub
"$H/venv/bin/pip" install -q --no-deps holos-tts-onnx==0.4 "git+https://github.com/patriotyk/ipa-uk.git@3faf05ec50fd4880965b6c76f8e479a4f82117f5"
echo "ready: $H/holos"
