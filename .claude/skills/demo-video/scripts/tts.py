"""tts.py <dir>: sentences.json -> wav/<id>.wav, and writes each clip length back as "dur".

English (default): Kokoro, VOICE=af_heart LANG_CODE=en-us SPEED=0.97.
Ukrainian: LANG_CODE=uk, HolosTTS, VOICE=Speaker_84 SPEED=1.0; every "say" needs stress marks (see SKILL.md).
Run before every recording.
"""
import json, os, re, sys
import soundfile as sf

home = os.environ.get("DEMO_VIDEO_HOME", os.path.expanduser("~/.cache/demo-video"))
lang = os.environ.get("LANG_CODE", "en-us")
env = os.environ.get
d = sys.argv[1]
path = os.path.join(d, "sentences.json")
sentences = json.load(open(path, encoding="utf-8"))
text = lambda s: s.get("say") or s["caption"]

if lang == "uk":
    # A word with two or more vowels and no stress mark would be read with the wrong stress.
    vowels = "аеєиіїоуюя"
    bad = sorted({w for s in sentences for w in re.findall(r"[\w'’́-]+", text(s).lower())
                  if "́" not in w and sum(c in vowels for c in w) > 1})
    foreign = sorted({w for s in sentences for w in re.findall(r"[A-Za-z0-9]+", text(s))})
    if bad or foreign:
        sys.exit(f"no stress mark: {' '.join(bad)}\nwrite in Ukrainian words: {' '.join(foreign)}")
    from holos_onnx import HolosTTS
    from ipa_uk import ipa
    model = HolosTTS(f"{home}/holos")
    voice, speed = env("VOICE", "Speaker_84"), float(env("SPEED", "1.0"))
    say = lambda t: (model.generate(ipa(t), voice=voice, speed=speed).squeeze(), model.sample_rate)
else:
    from kokoro_onnx import Kokoro
    model = Kokoro(f"{home}/kokoro-v1.0.int8.onnx", f"{home}/voices-v1.0.bin")
    voice, speed = env("VOICE", "af_heart"), float(env("SPEED", "0.97"))
    say = lambda t: model.create(t, voice=voice, speed=speed, lang=lang)

os.makedirs(os.path.join(d, "wav"), exist_ok=True)
for s in sentences:
    audio, rate = say(text(s))
    sf.write(os.path.join(d, "wav", s["id"] + ".wav"), audio, rate)
    s["dur"] = round(len(audio) / rate, 3)
json.dump(sentences, open(path, "w", encoding="utf-8"), indent=1, ensure_ascii=False)
print(f'{len(sentences)} sentences, {sum(s["dur"] for s in sentences):.0f} s of speech')
