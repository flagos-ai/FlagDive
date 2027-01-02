#!/usr/bin/env python3
"""One local JSON request for the Day 0 server. Run in its media namespace."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import time
from urllib.request import Request, urlopen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--belt", action="store_true")
    args = parser.parse_args()
    data = json.load(sys.stdin)
    jpeg = base64.b64decode(data["jpeg"], validate=True)
    if data["color"] not in ("blue", "red") or not jpeg.startswith(b"\xff\xd8"):
        raise ValueError("Expected a parcel color and JPEG")
    sha = hashlib.sha256(jpeg).hexdigest()
    if args.belt:
        port = int(os.getenv("INNATA_BELT_PORT", "18081"))
        payload = json.dumps(dict(jpeg=data["jpeg"], color=data["color"])).encode()
        req = Request(f"http://127.0.0.1:{port}/point", payload, {"Content-Type": "application/json"})
        start = time.perf_counter()
        with urlopen(req, timeout=12) as response:
            result = json.load(response)
        result["request_ms"] = round(1000 * (time.perf_counter() - start))
        if result.get("mode") != "belt-json-v1" or result.get("sha") != sha or result.get("color") != data["color"]:
            raise ValueError("Mismatched belt prediction")
        print(json.dumps(result))
        return

    import innata
    with tempfile.TemporaryDirectory(dir=os.environ["INNATA_MEDIA_ROOT"]) as directory:
        image = Path(directory) / (sha + ".jpg")
        image.write_bytes(jpeg)
        item = dict(sha=sha, color=data["color"])
        print(json.dumps(innata.predict(image, item, int(os.getenv("INNATA_PORT", "8000")))))


if __name__ == "__main__":
    main()
