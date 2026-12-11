"""tts.py <dir>: sentences.json -> wav/<id>.wav, and writes each clip length back as "dur".

VOICE=af_heart LANG_CODE=en-us SPEED=0.97 override the voice. Run before every recording.
"""
import json, os, sys
import soundfile as sf
from kokoro_onnx import Kokoro

home = os.environ.get("DEMO_VIDEO_HOME", os.path.expanduser("~/.cache/demo-video"))
k = Kokoro(f"{home}/kokoro-v1.0.int8.onnx", f"{home}/voices-v1.0.bin")
d = sys.argv[1]
path = os.path.join(d, "sentences.json")
sentences = json.load(open(path))
os.makedirs(os.path.join(d, "wav"), exist_ok=True)
for s in sentences:
    audio, rate = k.create(s.get("say") or s["caption"], voice=os.environ.get("VOICE", "af_heart"),
                           speed=float(os.environ.get("SPEED", "0.97")), lang=os.environ.get("LANG_CODE", "en-us"))
    sf.write(os.path.join(d, "wav", s["id"] + ".wav"), audio, rate)
    s["dur"] = round(len(audio) / rate, 3)
json.dump(sentences, open(path, "w"), indent=1, ensure_ascii=False)
print(f'{len(sentences)} sentences, {sum(s["dur"] for s in sentences):.0f} s of speech')
