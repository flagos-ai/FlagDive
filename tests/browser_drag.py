"""Optional offline Chromium input and frame check. No model or benchmark assets."""
import base64
import json
import math
import random
import statistics
import sys
import time
from unittest.mock import patch

import av

from benchmarks import host


def fixture(page):
    page.set_content("""
    <style>
      body {margin:0}
      div {position:absolute;top:50px;width:60px;height:60px;background:#6b5}
      #dest {background:#49d}
      input {position:absolute;top:185px;left:132px;width:1016px;height:30px;margin:0}
      canvas {position:absolute;top:280px;background:#eee}
    </style>
    <div draggable="true" id="src"></div><div id="dest"></div>
    <input type="range" id="slider" min="0" max="100" value="50">
    <canvas id="pad" width="1280" height="520"></canvas>
    <script>
      window.count = 0
      window.points = []
      src.ondragstart = e => e.dataTransfer.setData('text/plain','sample')
      dest.ondragover = e => e.preventDefault()
      dest.ondrop = e => {
        e.preventDefault()
        if(e.isTrusted && e.dataTransfer.getData('text/plain') === 'sample') count++
      }
      slider.oninput = e => { if(e.isTrusted) count++ }
      const pen = pad.getContext('2d')
      pad.onpointerdown = e => {
        pad.setPointerCapture(e.pointerId)
        pen.beginPath()
        pen.moveTo(e.offsetX, e.offsetY)
      }
      pad.onpointermove = e => {
        if(e.buttons === 1 && e.isTrusted) {
          pen.lineTo(e.offsetX, e.offsetY)
          pen.stroke()
          points.push([e.clientX,e.clientY])
        }
      }
      pad.onpointerup = e => { if(e.isTrusted) count++ }
    </script>
    """)


def baseline(page, cmd):
    page.mouse.move(*cmd["at"])
    page.mouse.down()
    try:
        page.mouse.move(*cmd["end"], steps=12)
    finally:
        page.mouse.up()


def main():
    rng = random.Random(625)
    encoder, decoder = host.encoder(), av.CodecContext.create("mjpeg", "r")
    output = av.CodecContext.create("h264", "r")
    serial = 0
    records = []

    def sink(kind, serial, data, digest, ready_us):
        nonlocal received
        assert 0 <= ready_us <= host.source_us()
        assert kind == "frame" and serial == received
        frame, = output.decode(av.Packet(base64.b64decode(data)))
        assert (frame.width, frame.height) == (1280, 800)
        received += 1

    received = 0
    options = dict(executable_path="/usr/bin/chromium", chromium_sandbox=True) if sys.argv[1:] == ["--system"] else {}
    with host.live_driver() as pw, pw.chromium.launch(**options) as browser, patch.object(host, "send", sink):
        page = browser.new_page(viewport=host.VIEW, offline=True, service_workers="block")
        fixture(page)
        for n in range(20):
            a, b = rng.randrange(80, 430), rng.randrange(850, 1200)
            if n % 2:
                a, b = b, a
            value = rng.randrange(10, 36) if n % 2 else rng.randrange(65, 91)
            pairs = [("drop", [a, 80], [b, 80]),
                     ("slider", [640, 200], [140+10*value, 200]),
                     ("stroke", [a, rng.randrange(310, 740)], [b, rng.randrange(310, 740)])]
            for name, start, end in pairs:
                for driver in ([baseline, host.act] if (n//2) % 2 else [host.act, baseline]):
                    page.evaluate("""([a,b]) => {
                        src.style.left = (a-30)+'px'
                        dest.style.left = (b-30)+'px'
                        slider.value = 50
                        count = 0
                        points = []
                        pen.clearRect(0,0,pad.width,pad.height)
                    }""", [a, b])
                    host.capture(page, encoder, decoder, serial)
                    serial += 1
                    t0 = time.monotonic()
                    driver(page, dict(action="drag", at=start, end=end))
                    t1 = time.monotonic()
                    host.capture(page, encoder, decoder, serial)
                    serial += 1
                    t2 = time.monotonic()
                    count, actual, points = page.evaluate("() => [count, +slider.value, points]")
                    if name == "slider":
                        assert count > 0 and abs(actual-value) <= 1
                    else:
                        assert count == 1
                    if name == "stroke":
                        assert len(points) >= 3 and points[-1] == end
                        dx, dy = end[0]-start[0], end[1]-start[1]
                        for x, y in points:
                            assert abs(dx*(y-start[1]) - dy*(x-start[0])) <= 2*math.hypot(dx, dy)
                    records.append((name, driver.__name__, (t1-t0)*1000, (t2-t0)*1000))
    assert received == serial == 240
    for driver in ("baseline", "act"):
        for name in ("drop", "slider", "stroke", "all"):
            series = [r for r in records if r[1] == driver and name in ("all", r[0])]
            def stats(index):
                v = sorted(r[index] for r in series)
                return [round(statistics.median(v), 1), round(v[math.ceil(.95*len(v))-1], 1)]
            print(json.dumps(dict(driver=driver, task=name, verified=len(series),
                                  input_ms=stats(2), input_and_capture_ms=stats(3),
                                  over_300ms=sum(r[3] >= 300 for r in series))))


if __name__ == "__main__":
    main()
