"""Offline browser pressure test. No benchmark, task prompt or decision model."""
import base64
import json
import os
import threading
import time
from unittest.mock import patch

import av

from benchmarks import host
from benchmarks.private_view import PrivateView


def measure(pw, display):
    browser = pw.chromium.launch(executable_path="/usr/bin/chromium", chromium_sandbox=True,
                                 headless=not display, ignore_default_args=["--mute-audio"],
                                 args=["--window-position=0,0", "--window-size=1280,940"] if display else [])
    fd, out = os.pipe()
    view = None
    try:
        page = browser.new_page(viewport=host.VIEW, offline=True)
        if display:
            view = PrivateView(page)
        page.set_content("""<style>body{margin:0;background:#135}
            div{width:80px;height:80px;background:red;position:absolute;bottom:0;right:0}</style>
            <div></div><script>
              window.clicks=[];
              addEventListener("pointerdown",e=>clicks.push([e.clientX,e.clientY,e.isTrusted]));
            </script>""")
        page.wait_for_timeout(250)
        requests = host.Requests(fd)
        frames = host.BrowserFrames(page, requests,
            lambda: page.url == "about:blank" and len(page.context.pages) == 1, view)
        if not display:
            page.screencast.start(on_frame=frames.frame, size=host.VIEW, quality=91)
        held = host.HeldInput(page, frames.checkpoint)
        packets = []
        def sink(kind, serial, data, **_):
            assert kind == "frame" and serial == len(packets)
            packets.append((time.monotonic(), data))

        def request():
            # At most one pending request, just like the live surface.
            due = time.monotonic() + .1
            for i in range(1, 17):
                time.sleep(max(0, due-time.monotonic()))
                now = time.monotonic()
                due = (now if now-due > .08 else due) + .1
                os.write(out, b'{"type":"frame"}\n')
                while len(packets) <= i and not done.wait(.005):
                    pass
                if done.is_set():
                    return

        with patch.object(host, "send", sink):
            for x, y in ((3, 4), (1276, 796)):
                frames.read()
                assert frames.dispatch(held, dict(action="click", at=[x, y], observed=frames.n-1,
                                                  basis=frames.n-1)) is None
            assert page.evaluate("clicks") == [[3, 4, True], [1276, 796, True]]
            packets.clear()
            frames.n = 0
            frames.cache.clear()
            frames.enc = host.encoder()
            frames.read()
            # Use the same blocking query as the host on a neutral test surface.
            page.evaluate("""() => setTimeout(() => {
                const start=performance.now();
                while (performance.now()-start<1350) {}
                document.body.style.background='#7ac';
            }, 35)""")
            done = threading.Event()
            sender = threading.Thread(target=request, daemon=True)
            sender.start()
            try:
                time.sleep(.065)
                start = time.monotonic()
                assert frames.during(page.locator("div").is_visible)
                blocked = time.monotonic() - start
                through = frames.n
                assert frames.dispatch(held, dict(action="click", at=[300, 400], observed=0, basis=0)) == "expired_input"
                if display:
                    assert through > 1 and not frames.cache
                    assert frames.dispatch(held, dict(action="click", at=[300, 400], observed=through-1,
                                                      basis=through-1)) == "expired_input"
                while len(packets) < 17:
                    if not requests.queue:
                        requests.read(2)
                    assert requests.take_frame()
                    frames.read()
            finally:
                done.set()
                sender.join(2)
            assert page.evaluate("clicks.length") == 2
            if display:
                popup = browser.new_page(viewport=host.VIEW, offline=True)
                try:
                    view.capture()
                except RuntimeError:
                    pass
                else:
                    raise AssertionError("second window accepted")
                popup.close()
        video = av.CodecContext.create("h264", "r")
        samples = []
        for stamp, data in packets:
            image, = video.decode(av.Packet(base64.b64decode(data)))
            assert (image.width, image.height) == (1280, 800)
            rgb = image.to_image()
            assert rgb.getpixel((1276, 796))[0] > 220
            samples.append(rgb.getpixel((3, 4))[0])
        assert samples[0] < 40 and samples[-1] > 90, samples
        gaps = [round((b[0]-a[0])*1000) for a, b in zip(packets, packets[1:])]
        return dict(source="display" if display else "browser", blocked_ms=round(blocked*1000),
                    frames_during=through-1, clicks=2, gaps_ms=gaps)
    finally:
        if view is not None:
            view.close()
        browser.close()
        os.close(fd)
        os.close(out)


if __name__ == "__main__":
    with host.live_driver() as driver:
        for display in [False, True, True, False, False, True]:
            print(json.dumps(measure(driver, display)), flush=True)
