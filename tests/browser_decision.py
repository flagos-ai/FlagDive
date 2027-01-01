"""Offline delayed point race. Only the fixture provides coordinates. No model or remote input."""
import io
import json
import random
import statistics
import time
from unittest.mock import Mock, patch

from PIL import Image

from benchmarks import host


def run(browser, start, end, shift, bound):
    page = browser.new_page(viewport=host.VIEW, offline=True)
    try:
        page.set_content('<style>button{position:absolute;width:140px;height:80px;'
                         'transform:translate(-50%,-50%);border:0;background:#bbb}'
                         '#target{background:#24d}</style><button id="target"></button>'
                         '<button id="other"></button><div style="height:10px;width:10px"></div>')
        page.evaluate("""points => {
            window.down = [];
            document.addEventListener('pointerdown', e => down.push([e.target.id, e.isTrusted]));
            window.arrange = p => document.querySelectorAll('button').forEach((b,i) => {
                b.style.left = p[i][0]+'px'; b.style.top = p[i][1]+'px';
            });
            arrange(points);
        }""", [start, end])
        # The browser can deliver a white surface between DOM setup and
        # paint. The fixture requires an already visible initial button.
        page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(1))))")
        clock = Mock()
        clock.revoked.return_value = clock.take_frame.return_value = False
        frames = host.BrowserFrames(page, clock, lambda: page.url == "about:blank" and len(page.context.pages) == 1)
        held = host.HeldInput(page, frames.checkpoint)
        with patch.object(host, "send", lambda *a, **kw: None), page.screencast.start(
                on_frame=frames.frame, quality=91, size=host.VIEW):
            begin = time.monotonic()
            for slot in range(9):
                time.sleep(max(0, begin + slot / 10 - time.monotonic()))
                if slot == 4:
                    if shift:
                        page.evaluate("p => arrange(p)", [end, start])
                    else:
                        page.evaluate("document.querySelector('div').style.background='black'")
                frames.read()
            assert frames.n == len(frames.cache) == 9
            assert frames.cache[0][0] != frames.cache[-1][0]
            with Image.open(io.BytesIO(frames.cache[0][1])) as first:
                assert first.getpixel(tuple(start))[2] - first.getpixel(tuple(start))[0] > 100, "Pre-paint frame"
            # The live-only control deliberately treats admission as model time.
            cmd = dict(action="click", at=start, observed=8, basis=0 if bound else 8)
            before = time.monotonic()
            verdict = frames.dispatch(held, cmd)
            ms = round(1000*(time.monotonic()-before), 2)
        down = page.evaluate("down")
        if shift and bound:
            assert verdict == "target_changed" and not down, (verdict, down)
        else:
            assert verdict is None and down == [["other" if shift else "target", True]], (verdict, down)
        return dict(ms=ms, blocked=bool(verdict), wrong=down == [["other", True]], correct=down == [["target", True]])
    finally:
        page.close()


def main():
    rng = random.Random(109)
    outcomes = {}
    with host.live_driver() as driver, driver.chromium.launch() as browser:
        for i in range(20):
            start = [rng.randint(135, 490), rng.randint(160, 655)]
            end = [rng.randint(760, 1140), rng.randint(160, 655)]
            for shift in [True, False]:
                for bound in [bool(i % 2), not bool(i % 2)]:
                    row = run(browser, start, end, shift, bound)
                    outcomes.setdefault((shift, bound), []).append(row)
    for (shift, bound), rows in outcomes.items():
        times = sorted(row["ms"] for row in rows)
        print(json.dumps(dict(shift=shift, bound=bound, n=len(rows),
                              p50_ms=statistics.median(times), p95_ms=times[18],
                              **{k:sum(row[k] for row in rows) for k in ("blocked", "wrong", "correct")})))


if __name__ == "__main__":
    main()
