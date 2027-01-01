"""Offline timing control for a synchronous Chromium input and capture loop."""
import csv
import random
import sys
import time
from unittest.mock import patch

import av

from benchmarks import host


def measure(browser, delay, paths, block):
    page = browser.new_page(viewport=host.VIEW, offline=True)
    try:
        page.set_content('<canvas width="1200" height="700"></canvas>')
        # A private surface with bounded work on every render. No game,
        # network, audio, model or native desktop input is involved.
        page.evaluate("""delay => {
            const ctx = document.querySelector('canvas').getContext('2d');
            window.events = [];
            for (const name of ['pointerdown','pointerup'])
                addEventListener(name, e => events.push([name,e.clientX,e.clientY]));
            let x = 0;
            function frame() {
                ctx.clearRect(0,0,1200,700);
                ctx.fillRect(x++ % 1100, 100, 80, 50);
                const until = performance.now() + delay;
                while (performance.now() < until) {}
                requestAnimationFrame(frame);
            }
            requestAnimationFrame(frame);
        }""", delay)
        enc, dec = host.encoder(), av.CodecContext.create("mjpeg", "r")
        held = host.HeldInput(page)
        stamps, cache, expected = [], [], []

        def sink(kind, serial, ready_us, **_):
            assert kind == "frame" and serial == len(stamps)
            stamps.append(ready_us)

        with patch.object(host, "send", sink):
            due = time.monotonic() + .1
            host.remember(cache, host.capture(page, enc, dec, 0))
            for serial, (action, start, end) in enumerate(paths):
                begin = time.monotonic()
                if action != "idle":
                    cmd = dict(action=action, at=start, end=end, observed=serial)
                    reason = host.dispatch_current(held, cmd, cache, serial+1)
                    if reason:
                        raise RuntimeError(reason)
                    expected.extend([["pointerdown", *start], ["pointerup", *(start if action == "click" else end)]])
                post_ms = (time.monotonic() - begin) * 1000
                # Aim for one new image every 100 ms. Never fabricate a missed slot.
                time.sleep(max(0, due - time.monotonic()))
                now = time.monotonic()
                due = (now if now - due > .08 else due) + .1
                host.remember(cache, host.capture(page, enc, dec, serial+1))
                yield [block, delay, serial, action, round(post_ms, 3), (stamps[-1]-stamps[-2])/1000]
        assert page.evaluate("window.events") == expected
    finally:
        page.close()


def main():
    rng = random.Random(42341)
    rows = []
    with host.live_driver() as driver, driver.chromium.launch() as browser:
        for block, order in enumerate(((0, 50), (50, 0))):
            paths = [(name, (rng.randrange(100, 500), 200), (rng.randrange(700, 1100), 500))
                     for _ in range(10) for name in ("idle", "click", "drag")]
            rng.shuffle(paths)
            for delay in order:
                rows.extend(measure(browser, delay, paths, block))
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["block", "busy_ms", "position", "action", "post_ms", "interval_ms"])
    writer.writerows(rows)


if __name__ == "__main__":
    main()
