#!/usr/bin/env python3
"""One local JSON request for the Day 0 server. Run in its media namespace."""
import base64
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile

import innata


def main():
    data = json.load(sys.stdin)
    jpeg = base64.b64decode(data["jpeg"], validate=True)
    if data["color"] not in ("blue", "red") or not jpeg.startswith(b"\xff\xd8"):
        raise ValueError("Expected a parcel color and JPEG")
    sha = hashlib.sha256(jpeg).hexdigest()
    with tempfile.TemporaryDirectory(dir=os.environ["INNATA_MEDIA_ROOT"]) as directory:
        image = Path(directory) / (sha + ".jpg")
        image.write_bytes(jpeg)
        item = dict(sha=sha, color=data["color"])
        print(json.dumps(innata.predict(image, item, int(os.getenv("INNATA_PORT", "8000")))))


if __name__ == "__main__":
    main()
