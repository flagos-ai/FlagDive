"""Optional offline Chromium capture check. No benchmark content or model."""
import base64
import hashlib
import json
import math
import os
import statistics
import time
from unittest.mock import patch

import av
from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright

from benchmarks import host


def fixture(browser):
    page = browser.new_page(viewport=host.VIEW, offline=True, service_workers="block")
    pending = []
    page.route("**/*", lambda route: pending.append(route))
    page.set_content("""
      <style>
        @font-face {font-family:late;src:url(https://missing.invalid/pending.woff2);font-display:swap}
        body {font:32px late,monospace}
        div {background:#dc8a64;width:120px;height:65px;animation:motion 1s infinite alternate linear}
        @keyframes motion {to{transform:translate(700px,35px)}}
      </style>
      Sample <div></div><input autofocus>
    """, wait_until="domcontentloaded")
    page.wait_for_timeout(80)
    assert len(pending) == 1
    return page, pending[0]


def main():
    key = "PW_TEST_SCREENSHOT_NO_FONTS_READY"
    with patch.dict(os.environ):
        os.environ.pop(key, None)
        with sync_playwright() as driver, driver.chromium.launch() as browser:
            page, font = fixture(browser)
            try:
                page.screenshot(type="jpeg", quality=91, timeout=1200)
            except PlaywrightTimeout as e:
                assert "waiting for fonts to load" in str(e)
            else:
                raise AssertionError("Recheck the baseline font barrier")
            finally:
                font.abort()
        with host.live_driver() as driver, driver.chromium.launch() as browser:
            assert key not in os.environ
            page, font = fixture(browser)
            enc = host.encoder()
            dec = av.CodecContext.create("mjpeg", "r")
            video = av.CodecContext.create("h264", "r")
            decoded, latency, stamps = [], [], set()

            def sink(kind, serial, data, digest, ready_us):
                assert 0 <= ready_us <= host.source_us()
                assert kind == "frame" and serial == len(decoded)
                frame, = video.decode(av.Packet(base64.b64decode(data)))
                assert (frame.width, frame.height) == (1280, 800)
                decoded.append(digest)

            with patch.object(host, "send", sink):
                for n in range(40):
                    start = time.monotonic()
                    if n % 10 == 0:
                        host.act(page, dict(action="key", key="x"))
                    stamp, raw, _ = host.capture(page, enc, dec, n)
                    assert stamp == decoded[-1] == hashlib.sha256(raw).hexdigest()
                    stamps.add(stamp)
                    latency.append(1000 * (time.monotonic() - start))
                    time.sleep(max(0, .1 - latency[-1]/1000))
            assert len(stamps) > 20 and len(decoded) == 40
            assert page.locator("input").input_value() == "xxxx"
            font.abort()
            print(json.dumps(dict(decoded=len(decoded), distinct=len(stamps),
                  p50_ms=round(statistics.median(latency), 2),
                  p95_ms=round(sorted(latency)[math.ceil(.95*len(latency))-1], 2))))


if __name__ == "__main__":
    main()
