"""Offline timing control for Chromium. The same pointer path runs at two loads."""
import base64
import csv
import random
import sys
import time
from unittest.mock import patch

import av

from benchmarks import host


class Clock:
    """One pending request, at the same cadence as the local video sender."""
    def __init__(self):
        self.due = time.monotonic() + .1

    def revoked(self):
        return False

    def take_frame(self):
        now = time.monotonic()
        if now < self.due:
            return False
        self.due = (now if now - self.due > .08 else self.due) + .1
        return True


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
        clock = Clock()
        frames = host.BrowserFrames(page, clock, lambda: page.url == "about:blank" and len(page.context.pages) == 1)
        held = host.HeldInput(page, frames.checkpoint)
        video = av.CodecContext.create("h264", "r")
        stamps, expected = [], []

        def sink(kind, serial, ready_us, data, **_):
            assert kind == "frame" and serial == len(stamps)
            frame, = video.decode(av.Packet(base64.b64decode(data)))
            assert (frame.width, frame.height) == (1280, 800)
            stamps.append(ready_us)

        with patch.object(host, "send", sink), page.screencast.start(
                on_frame=frames.frame, quality=91, size=host.VIEW):
            clock.due = time.monotonic() + .1
            frames.read()
            for serial, (action, start, end) in enumerate(paths):
                before = frames.n - 1
                begin = time.monotonic()
                if action != "idle":
                    cmd = dict(action=action, at=start, end=end, observed=before, basis=before)
                    reason = frames.dispatch(held, cmd)
                    if reason:
                        raise RuntimeError(reason)
                    expected.extend([["pointerdown", *start], ["pointerup", *(start if action == "click" else end)]])
                posted = time.monotonic()
                through = frames.n - 1
                if through > before:
                    assert not frames.cache
                time.sleep(max(0, clock.due - time.monotonic()))
                assert clock.take_frame()
                frames.read()
                assert frames.n == through+2 and frames.cache[-1][2] >= posted
                spans = [(stamps[i]-stamps[i-1])/1000 for i in range(before+1, frames.n)]
                yield [block, delay, serial, action, round((posted-begin)*1000, 3),
                       max(spans), through-before, round(sum(spans), 3)]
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
    writer.writerow(["block", "busy_ms", "position", "action", "post_ms", "max_interval_ms",
                     "intermediate_frames", "span_ms"])
    writer.writerows(rows)


if __name__ == "__main__":
    main()
