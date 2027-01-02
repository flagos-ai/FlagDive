"""Greedy, single-image pointing with the Innata-0 Day 0 server."""
import argparse
import json
import time
from pathlib import Path

import hashlib
from urllib.request import urlopen, Request


def parse_point(text):
    try:
        point = json.loads(text)
    except ValueError:
        return None
    if (isinstance(point, dict) and set(point) == {"x", "y"}
            and all(type(v) is int and 0 <= v <= 1000 for v in point.values())):
        return point
    return None


def predict(image, item, port):
    url = f"http://127.0.0.1:{port}/v1/chat/completions"
    if hashlib.sha256(image.read_bytes()).hexdigest() != item["sha"]:
        raise ValueError("JPEG digest mismatch")
    prompt = (
        f"Point to the center of the {item['color']} parcel on the conveyor. "
        'Return only a JSON object with integer values of the form '
        '{"x": ..., "y": ...}. Normalize both coordinates to [0, 1000], '
        'with (0, 0) at the top left and (1000, 1000) at the bottom right.'
    )
    payload = dict(model="Innata-0-Understanding", max_tokens=64, temperature=0.0,
                   messages=[dict(role="user", content=[
                       dict(type="image_url", image_url=dict(url=image.resolve().as_uri())),
                       dict(type="text", text=prompt)])])
    request = Request(url, json.dumps(payload).encode(), {"Content-Type": "application/json"})
    start = time.perf_counter()
    with urlopen(request, timeout=300) as response:
        text = json.load(response)["choices"][0]["message"]["content"]
    ms = round(1000 * (time.perf_counter() - start))
    return dict(item, point=parse_point(text), response=text, request_ms=ms)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("images", type=Path)
    args = parser.parse_args()
    for item in json.loads((args.images / "requests.json").read_text()):
        image = args.images / (item["sha"] + ".jpg")
        print(json.dumps(predict(image, item, args.port)), flush=True)


if __name__ == "__main__":
    main()
