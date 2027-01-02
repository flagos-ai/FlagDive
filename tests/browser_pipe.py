"""Real Chromium and controller pipe. No model, benchmark assets or device input."""
import base64
import json
import os
import threading
from unittest.mock import patch

import av

from benchmarks import host


def exercise(browser, interrupt):
    fd, out = os.pipe()
    wire, page_ref = [], []
    video = av.CodecContext.create("h264", "r")

    def post(kind, **kw):
        os.write(out, (json.dumps(dict(type=kind, **kw)) + "\n").encode())

    def setup(page, *_):
        page_ref.append(page)
        page.set_content('<canvas width="1200" height="700"></canvas>')
        if interrupt:
            page.once("console", lambda _: post("release"))
        page.evaluate("""() => {
            const ctx = document.querySelector("canvas").getContext("2d");
            window.pathLog = [];
            for (const name of ["pointerdown", "pointermove", "pointerup"]) {
                addEventListener(name, e => {
                    if (name === "pointermove" && !e.buttons) return;
                    pathLog.push([name, e.clientX, e.clientY, e.isTrusted]);
                    if (name === "pointermove") console.log("moving");
                });
            }
            let x = 0;
            function animate() {
                ctx.fillRect(x++ % 1000, 0, 1, 8);
                const until = performance.now() + 35;
                while (performance.now() < until) {}
                requestAnimationFrame(animate);
            }
            requestAnimationFrame(animate);
        }""")
        return "offline controller test"

    def receive(kind, **msg):
        wire.append((kind, msg))
        assert kind not in ("blocked", "retired") and len(wire) < 120
        if kind == "lobby":
            assert msg["protocol"] == 5
            post("listen")
            post("frame")
        if kind == "frame":
            frame, = video.decode(av.Packet(base64.b64decode(msg["data"])))
            assert (frame.width, frame.height) == (1280, 800)
            if msg["serial"] == 0:
                post("input", action="drag", at=[100, 120], end=[900, 520], seq=1, observed=0, basis=0)
            post("end" if any(t == "posted" for t, _ in wire) else "frame")

    try:
        with os.fdopen(fd, "rb") as stream, patch("sys.stdin", stream), \
                patch.object(host, "lobby", setup), patch.object(host, "send", receive):
            host.host("offline", None, browser, threading.Event())
        path = page_ref[0].evaluate("window.pathLog")
        frames = [e for t, e in wire if t == "frame"]
        assert [f["serial"] for f in frames] == list(range(len(frames)))
        assert all(x["ready_us"] < y["ready_us"] for x, y in zip(frames, frames[1:]))
        assert path[0] == ["pointerdown", 100, 120, True] and path[-1][0] == "pointerup"
        assert all(e[-1] for e in path) and sum(e[0] == "pointerup" for e in path) == 1
        if interrupt:
            assert wire[-1] == ("interrupted", {"seq": 1})
            assert not any(t in ("posted", "blocked") for t, _ in wire)
            assert 2 < len(path) < 6 and path[-1][1] < 900, path
        else:
            assert [p[1:3] for p in path[1:-1]] == [[300, 220], [500, 320], [700, 420], [900, 520]]
            assert path[-1][1:3] == [900, 520]
            ack, = [e for t, e in wire if t == "posted"]
            assert ack["through"] >= 1 and frames[-1]["serial"] == ack["through"] + 1
            assert wire[-3][0] == "posted" and wire[-2][0] == "frame", [t for t, _ in wire]
        print(json.dumps(dict(interrupt=interrupt, frames=len(frames), moves=len(path)-2, releases=1)))
    finally:
        os.close(out)
        if page_ref:
            page_ref[0].close()


if __name__ == "__main__":
    with host.live_driver() as driver, driver.chromium.launch() as browser:
        for stop in (False, True):
            exercise(browser, stop)
