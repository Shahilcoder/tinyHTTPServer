# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = ["kokoro-onnx==0.6.1", "soundfile"]
# ///
"""Turn narration/epNN.txt into audio/epNN.wav + src/timings/epNN.json.

usage: uv run tts/generate.py 01
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODELS = ROOT / "models"

VOICE = "af_heart"
SPEED = 1.25
LANG = "en-us"
LEAD_IN = 0.5  # seconds of silence before the first segment
GAP = 0.45  # seconds of silence between segments

ID_LINE = re.compile(r"^\[([a-z0-9_]+)\]$")


def parse_script(text: str) -> list[tuple[str, str]]:
    """'[id]' lines start a segment; the lines after it (joined by spaces) are its text."""
    segments: list[tuple[str, list[str]]] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        m = ID_LINE.match(line)
        if m:
            if any(seg_id == m.group(1) for seg_id, _ in segments):
                raise ValueError(f"duplicate segment id [{m.group(1)}]")
            segments.append((m.group(1), []))
        elif not segments:
            raise ValueError(f"text before the first [id]: {line[:40]!r}")
        else:
            segments[-1][1].append(line)
    if not segments:
        raise ValueError("script has no [id] segments")
    for seg_id, lines in segments:
        if not lines:
            raise ValueError(f"segment [{seg_id}] is empty")
    return [(seg_id, " ".join(lines)) for seg_id, lines in segments]


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("usage: uv run tts/generate.py NN")
    ep = sys.argv[1]
    model, voices = MODELS / "kokoro-v1.0.onnx", MODELS / "voices-v1.0.bin"
    if not model.exists() or not voices.exists():
        sys.exit("Kokoro model files missing: run `make models` first")

    import numpy as np
    import soundfile as sf
    from kokoro_onnx import Kokoro

    segments = parse_script((ROOT / "narration" / f"ep{ep}.txt").read_text())
    kokoro = Kokoro(str(model), str(voices))

    chunks, timings, t, rate = [], {}, LEAD_IN, 24000
    for i, (seg_id, text) in enumerate(segments, 1):
        samples, rate = kokoro.create(text, voice=VOICE, speed=SPEED, lang=LANG)
        duration = len(samples) / rate
        timings[seg_id] = {"start": round(t, 3), "duration": round(duration, 3)}
        chunks += [samples, np.zeros(int(GAP * rate), dtype=samples.dtype)]
        t += duration + GAP
        print(f"  [{i}/{len(segments)}] {seg_id}: {duration:.1f}s")

    audio = np.concatenate([np.zeros(int(LEAD_IN * rate), dtype=chunks[0].dtype), *chunks])
    out_wav = ROOT / "audio" / f"ep{ep}.wav"
    out_json = ROOT / "src" / "timings" / f"ep{ep}.json"
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    out_json.parent.mkdir(parents=True, exist_ok=True)
    sf.write(out_wav, audio, rate)
    out_json.write_text(json.dumps(timings, indent=2) + "\n")
    print(f"ep{ep}: {len(audio) / rate:.1f}s → {out_wav.relative_to(ROOT)}, {out_json.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
