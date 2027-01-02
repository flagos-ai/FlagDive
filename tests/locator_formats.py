"""Offline comparison of two lossless transport paths from the same source JPEG."""
import hashlib
import io
import json
import math
import random
import statistics
import time

from PIL import Image, ImageDraw
from benchmarks.host import snapshot_payload
from scripts.x11.owl.server import decode_image


def sample(seed):
    rng = random.Random(seed)
    image = Image.new("RGB", (1280, 800), "white")
    draw = ImageDraw.Draw(image)
    for _ in range(20 if seed % 2 else 220):
        x, y = rng.randrange(1200), rng.randrange(760)
        draw.rectangle((x, y, x + rng.randrange(5, 80), y + rng.randrange(5, 40)),
                       fill=tuple(rng.randrange(256) for _ in range(3)))
    out = io.BytesIO()
    image.save(out, "JPEG", quality=91)
    return out.getvalue()


def probe():
    rows = []
    for i in range(-2, 40):
        raw = sample(i)
        digest = hashlib.sha256(raw).hexdigest()
        pixels = []
        for source in ((True, False) if i % 4 < 2 else (False, True)):
            start = time.perf_counter()
            body = json.dumps(dict(target="shape", frame=digest, **snapshot_payload(raw, source)))
            image = decode_image(json.loads(body), source_jpeg=True)
            elapsed = 1000 * (time.perf_counter() - start)
            pixels.append(image.tobytes())
            if i >= 0:
                rows.append((source, len(body), elapsed))
        if pixels[0] != pixels[1]:
            raise ValueError("Pixel mismatch")
    for source in (False, True):
        sizes = [b for s, b, _ in rows if s == source]
        times = sorted(t for s, _, t in rows if s == source)
        print("JPEG" if source else "PNG", len(times), "requests", sum(sizes), "bytes",
              "P50/P95 ms", round(statistics.median(times), 2), round(times[math.ceil(.95 * len(times))-1], 2))


if __name__ == "__main__":
    probe()
