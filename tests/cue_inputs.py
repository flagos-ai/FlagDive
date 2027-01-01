"""Prepare independent acoustic controls locally on macOS. No microphone or playback."""
import json
import random
import struct
import subprocess
import sys
import tempfile
import wave
from math import pi, sin
from pathlib import Path

from PIL import Image


def speech(key):
    word = "zero one two three four five six seven eight nine".split()[key]
    with tempfile.TemporaryDirectory() as tmp:
        out = str(Path(tmp) / "speech.wav")
        subprocess.run(["say", "-v", "Samantha", "--file-format=WAVE", "--data-format=LEI16@16000",
                        "-o", out, f"Press the number {word} key once."], check=True)
        with wave.open(out, "rb") as f:
            if f.getparams()[:3] != (1, 2, 16000) or not 8000 <= f.getnframes() <= 40000:
                raise ValueError("Unexpected voice format or length")
            return f.readframes(f.getnframes())


def generate(root, seed):
    root.mkdir(mode=0o700)
    rng = random.Random(seed)
    Image.new("RGB", (1280, 800), "#868686").save(root / "neutral.jpg")
    # Alternate cue phase relative to the clock, not to any application's events.
    tone = b"".join(struct.pack("<h", round(8000 * sin(2 * pi * 740 * i / 16000)
                                           * min(1, i / 160, (4799-i) / 160))) for i in range(4800))
    pairs = []
    for i, key in enumerate(rng.sample(range(10), 4)):
        offset = (1200, 1600, 1400, 1800)[i]
        for kind, cue in (("speech", speech(key)), ("tone", tone)):
            pcm = bytearray(160000)
            pcm[offset*32:offset*32+len(cue)] = cue
            (root / f"{len(pairs)}.pcm").write_bytes(pcm)
            pairs.append(dict(kind=kind, key=str(key), offset=offset, length=len(cue)/32))
    (root / "pairs.json").write_text(json.dumps(dict(seed=seed, pairs=pairs)))


if __name__ == "__main__":
    generate(Path(sys.argv[1]), int(sys.argv[2]))
