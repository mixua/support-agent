---
name: demo-video
description: Make a narrated product demo video of a web page with a natural local voice (Kokoro "Heart" in English, HolosTTS in Ukrainian), smooth cursor, highlights and no subtitles. Use when asked to record, re-record or update a demo video or walkthrough, or to voice a script.
---

# Narrated demo video

Output: 1080p30 MP4, about 4 minutes, voice `af_heart` at speed 0.97, **no subtitles**. The owner chose
this voice and style; don't change them unasked. The voice runs locally: no text leaves the machine.

## Setup (once per machine)
Needs Node 22+, Chrome, ffmpeg, Python 3.10–3.13. `scripts/setup.sh` downloads ~120 MB from GitHub
(Kokoro, Apache 2.0) plus Python packages into `~/.cache/demo-video`; on a machine without it, ask the
owner before downloading. Then `npm ci` in `scripts/`. No Chrome: set `CHROME=/path/to/chromium`.

## Make a video
`S` = this skill's `scripts/`, `D` = a work folder **outside the repo**.

1. **Script.** `D/sentences.json`: a list of `{id, beat, caption, say?}`. `caption` is the spoken text;
   `say` overrides it where the voice needs help ("L zero" for "L0", "forty-two" for "42"). A new `beat`
   = a new scene with a pause. Plain, short sentences; a clause ending in `,` or `:` gets a short pause.
   Every claim must be true of what is on screen.
2. **Scenes.** `D/scenes.cjs`: one action per sentence id. Start from `examples/support-agent/`, which is
   the whole support-agent demo (copy both files; usually only a few lines change). Helpers: `show` (scroll +
   highlight), `hl`, `click`, `moveTo`, `frac`, `check`. Wait for real results, never for a guessed time, and
   `check()` each outcome the narration claims.
3. **Voice first:** `~/.cache/demo-video/venv/bin/python S/tts.py D`. It sets the clip lengths the recorder waits
   for, so re-run it after any text change, before recording.
4. **Record:** start the app, then `BASE_URL=http://localhost:PORT node S/record.cjs D`. Read `D/out/run.log`;
   every `ASSERT` line is a scene that did not happen as narrated. Fix it and re-record.
5. **Mux:** `node S/mux.cjs D final.mp4`.
6. **Check before sending:** `S/check.sh final.mp4`, then open the contact sheet and several
   `D/out/png/<id>.png`: right highlight, nothing cut off, no error on screen. You cannot hear the result;
   say so and ask the owner to listen.

Another voice: make 25–30 s samples of the real script, let the owner pick, and only then record.
Use `VOICE=` and `LANG_CODE=` with `tts.py`.

## Ukrainian
Default: HolosTTS `Speaker_84` (male). Run `scripts/setup-uk.sh` once (~325 MB; ask before downloading on a
new machine), then `LANG_CODE=uk` with `tts.py`.
- Put the stress mark (U+0301) after the stressed vowel in every `say` word with two or more vowels: `Це слу́жба підтри́мки`.
  Write numbers, names and abbreviations as Ukrainian words ("сорок два", "ел нуль"). `tts.py` lists what it can't read.
- The model is MIT, but its author says the preset voices were taken without their owners' consent and advises
  agreeing with the owner, or mixing voices, for commercial use. Remind the project owner before a video is
  published or goes to a client.

## Support-agent specifics
- **Offline rehearsal (free):** `cd app && PORT=3111 pnpm web`, then record. Only check `1e` ("not live") may fail.
  Leave port 3100 alone: it is the owner's own demo.
- **Live recording:** the OpenRouter key exists only as a GitHub Actions secret, so record in CI (about 10 min,
  about $0.02; live spend needs the owner's OK). On a working branch: copy `S/record.cjs`, `S/overlay.js`,
  `S/package*.json`, `sentences.json` (after `tts.py`), `scenes.cjs` and `examples/support-agent/record-ci.sh` to `demo-video/`,
  add the steps from `examples/support-agent/ci-steps.yml` to `.github/workflows/app.yml`, push, and run
  `gh workflow run app.yml --ref <branch> -f evals=false -f record=true -f budget_usd=0.10`. Download the `demo-video`
  artifact and mux with `OUT=<artifact folder> node S/mux.cjs D final.mp4` (keep the same `D/wav`). Then remove
  `demo-video/` and the workflow steps in a follow-up commit.
- **README copy:** under 10 MB so GitHub plays it:
  `ffmpeg -i final.mp4 -vf fps=15 -c:v libx264 -preset slow -crf 31 -pix_fmt yuv420p -c:a aac -ac 1 -b:a 80k -movflags +faststart docs/video/demo-live.mp4`.
  Also replace the poster `docs/video/demo-live.jpg`. Deliver through a PR.
