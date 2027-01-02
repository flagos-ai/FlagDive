"""Private Linux browser operator. Browser sound only, no host microphone."""
import base64
from collections import deque
from contextlib import contextmanager
from fractions import Fraction
import hashlib
import json
import os
import io
from pathlib import Path
import re
import select
import subprocess
import sys
import tempfile
import threading
import time

if __package__:
    from .arena import VIEW, TASKS, lobby, require
else:
    from arena import VIEW, TASKS, lobby, require


def tree_hash(root):
    digest = hashlib.sha256()
    for f in sorted(root.rglob("*")):
        if f.is_file():
            require(not f.is_symlink(), "Linked asset")
            digest.update(f.relative_to(root).as_posix().encode() + b"\x00")
            digest.update(hashlib.sha256(f.read_bytes()).digest())
    return digest.hexdigest()


lock = threading.Lock()
origin_ns = time.monotonic_ns()


def source_us():
    return (time.monotonic_ns() - origin_ns) // 1000


def send(kind, **data):
    with lock:
        print(json.dumps(dict(type=kind, **data), separators=(",", ":")), flush=True)


def pump(stream, gate):
    seq = 0
    while len(pcm := stream.read(640)) == 640:
        if gate.is_set():
            send("pcm", seq=seq, read_us=source_us(), data=base64.b64encode(pcm).decode())
            seq += 1


@contextmanager
def sound():
    with tempfile.TemporaryDirectory() as temp:
        server = temp + "/native"
        os.environ.update(PULSE_SERVER="unix:" + server, PULSE_SINK="arena", XDG_RUNTIME_DIR=temp)
        with subprocess.Popen(["pulseaudio", "-n", "--exit-idle-time=-1", "--daemonize=no",
                               "-L", "module-native-protocol-unix socket=" + server,
                               "-L", "module-null-sink sink_name=arena rate=48000"]) as pulse:
            try:
                for _ in range(600):
                    if Path(server).exists():
                        break
                    time.sleep(0.02)
                else:
                    raise RuntimeError("No private audio sink")
                with subprocess.Popen(["parec", "--raw", "--device=arena.monitor", "--format=s16le",
                                       "--rate=16000", "--channels=1", "--latency-msec=20"],
                                      stdout=subprocess.PIPE) as recorder:
                    gate = threading.Event()

                    thread = threading.Thread(target=pump, args=(recorder.stdout, gate), daemon=True)
                    thread.start()
                    try:
                        yield gate
                    finally:
                        gate.clear()
                        recorder.terminate()
                        thread.join(timeout=1)
            finally:
                pulse.terminate()


def encoder():
    import av
    enc = av.CodecContext.create("libx264", "w")
    enc.width, enc.height = VIEW["width"], VIEW["height"]
    enc.pix_fmt = "yuv420p"
    enc.time_base = Fraction(1, 10)
    enc.framerate = Fraction(10, 1)
    enc.options = {"preset":"ultrafast", "tune":"zerolatency", "crf":"18",
                   "x264-params":"keyint=10:scenecut=0:repeat-headers=1:annexb=1:threads=2"}
    enc.open()
    return enc


@contextmanager
def live_driver():
    """Capture the composited viewport even while a web font is pending."""
    from playwright.sync_api import sync_playwright
    # Playwright 1.61's screenshotter normally waits for document.fonts.ready.
    # Scope its internal switch to the private driver. Keep the same timeout,
    # rasterization and frame checks. Revalidate on any Playwright upgrade.
    key = "PW_TEST_SCREENSHOT_NO_FONTS_READY"
    prior = os.environ.get(key)
    os.environ[key] = "1"
    try:
        driver = sync_playwright().start()
    finally:
        if prior is None:
            del os.environ[key]
        else:
            os.environ[key] = prior
    try:
        yield driver
    finally:
        driver.stop()


def capture(page, enc, decoder, number, started=None):
    from playwright.sync_api import TimeoutError as CaptureTimeout
    if started is None:
        started = time.monotonic()
    try:
        raw = page.screenshot(type="jpeg", quality=91, timeout=300, caret="initial")
    except CaptureTimeout:
        # Only retry the read. Share the existing deadline, and never
        # present a slow read as a fresh basis for a queued write.
        remaining = int((started + 1.2 - time.monotonic()) * 1000)
        if remaining < 1:
            raise
        raw = page.screenshot(type="jpeg", quality=91, timeout=remaining, caret="initial")
    return encode(raw, enc, decoder, number, started)


def encode(raw, enc, decoder, number, started):
    import av
    ready_us = source_us()
    image, = decoder.decode(av.Packet(raw))
    require((image.width, image.height) == (1280,800), "Frame size changed")
    frame = image.reformat(format="yuv420p")
    frame.pts = number
    packet, = enc.encode(frame)
    digest = hashlib.sha256(raw).hexdigest()
    send("frame", serial=number, ready_us=ready_us, digest=digest, data=base64.b64encode(bytes(packet)).decode())
    return digest, raw, started


class Requests:
    """One reader. A browser callback may service frame demand but never dispatch input."""
    def __init__(self, fd):
        self.fd, self.data, self.queue, self.closed = fd, b"", deque(), False
        self.guard = threading.Lock()

    def read(self, timeout):
        if self.closed or not select.select([self.fd], [], [], timeout)[0]:
            return
        chunk = os.read(self.fd, 4096)
        if not chunk:
            self.closed = True
            return
        self.data += chunk
        require(len(self.data) < 16384, "Oversize controller input")
        while b"\n" in self.data:
            line, self.data = self.data.split(b"\n", 1)
            self.queue.append(json.loads(line))
            require(len(self.queue) <= 32, "Controller backlog")

    def revoked(self):
        with self.guard:
            self.read(0)
            return self.stopped()

    def stopped(self):
        return self.closed or any(m["type"] in ("end", "settle", "release") for m in self.queue)

    def demand(self):
        # During a synchronous browser call only a frame may pass a pending
        # command. Never overtake a stop. The browser owns all command execution.
        with self.guard:
            self.read(0)
            if not self.stopped():
                for i, msg in enumerate(self.queue):
                    if msg["type"] == "frame":
                        del self.queue[i]
                        return True
        return False

    def take_frame(self):
        if self.queue and self.queue[0]["type"] == "frame":
            self.queue.popleft()
            return True
        return False


class BrowserFrames:
    """Demand-driven capture. Intermediate frames are visible but cannot authorize writes."""
    def __init__(self, page, requests, current, view=None):
        import av
        self.page, self.requests, self.current = page, requests, current
        self.enc, self.decoder = encoder(), av.CodecContext.create("mjpeg", "r")
        self.cache, self.n = [], 0
        self.start = self.failure = None
        self.waiting = False
        self.moving = True
        self.view = view
        if view is not None:
            self.lost = threading.Event()
            def invalidate(*_):
                self.lost.set()
            page.on("close", invalidate)
            page.on("crash", invalidate)
            page.context.on("page", invalidate)
            page.on("framenavigated", lambda f: invalidate() if f == page.main_frame else None)

    def display_frame(self, intermediate=False):
        require(not self.lost.is_set(), "Lost display scope")
        raw, started = self.view.capture()
        require(not self.lost.is_set(), "Lost display scope")
        frame = encode(raw, self.enc, self.decoder, self.n, started)
        self.n += 1
        if intermediate:
            self.cache.clear()
        else:
            remember(self.cache, frame)

    def during(self, operation):
        if self.view is None:
            return operation()
        require(not self.lost.is_set() and self.current(), "Lost display scope")
        done = threading.Event()

        def pump_display():
            try:
                # Playwright remains confined to the operator thread. No
                # parallel writer or action queue. Join before posting ACK.
                while not done.wait(.01):
                    if self.requests.demand():
                        self.display_frame(intermediate=True)
            except Exception as exc:
                self.failure = exc

        worker = threading.Thread(target=pump_display, daemon=True)
        worker.start()
        try:
            result = operation()
        finally:
            done.set()
            worker.join()
        if self.failure:
            raise self.failure
        require(not self.lost.is_set() and self.current(), "Lost display scope")
        return result

    def read(self):
        if self.view is not None:
            self.page.wait_for_timeout(1)
            require(self.current(), "Left benchmark")
            self.display_frame()
            return
        # A static surface may not emit frames. Keep the same screenshot
        # deadline and spend at most one short window polling the driver.
        started = time.monotonic()
        self.waiting, self.start = True, time.time()
        try:
            limit = started + (.065 if self.moving else .008)
            while self.waiting and not self.failure and time.monotonic() < limit:
                self.page.wait_for_timeout(5)
        finally:
            self.start = None
        if self.failure is not None:
            raise self.failure
        self.moving = not self.waiting
        if self.waiting:
            self.waiting = False
            require(self.current(), "Left benchmark")
            remember(self.cache, capture(self.page, self.enc, self.decoder, self.n, started))
            self.n += 1

    def frame(self, event):
        # Playwright pumps callbacks even while a synchronous pointer move
        # is waiting. Reject callbacks buffered before this operation.
        if self.start is None or self.failure is not None:
            return
        try:
            stamp = event["timestamp"] / 1000
            age = time.time() - stamp
            if not (stamp > self.start and 0 <= age < .1):
                return
            if not self.current():
                return
            if self.waiting:
                self.waiting, self.start = False, None
                remember(self.cache, encode(event["data"], self.enc, self.decoder, self.n, time.monotonic()-age))
                self.n += 1
                return
            if self.requests.revoked() or not self.requests.take_frame():
                return
            self.start = stamp
            self.cache.clear()
            encode(event["data"], self.enc, self.decoder, self.n, time.monotonic()-age)
            self.n += 1
        except Exception as exc:
            # A callback exception alone does not terminate the sync driver.
            self.failure = exc

    def checkpoint(self):
        if self.failure is not None:
            raise self.failure
        if self.requests.revoked() or not self.current() or (self.view is not None and self.lost.is_set()):
            raise InterruptedError("Input interrupted")

    def dispatch(self, held, msg, verified=None):
        if self.view is not None and msg["action"] != "release":
            self.view.verify()
        if self.requests.revoked():
            return "expired_input"
        require(self.current(), "Left benchmark")
        self.moving = True
        self.start = time.time()
        try:
            return dispatch_current(held, msg, self.cache, self.n, verified,
                                    self.during if self.view is not None else None)
        finally:
            # Close admission before acknowledging. Later reads require a
            # new browser timestamp or a fresh screenshot.
            self.start = None
            if self.failure is not None:
                raise self.failure


def remember(cache, frame):
    """Keep a contiguous suffix of timely source frames for input validation."""
    if time.monotonic() - frame[2] >= .30:
        cache.clear()
        return
    if cache and frame[2] - cache[-1][2] >= .30:
        cache.clear()
    cache.append(frame)
    del cache[:-13]


def dispatch_current(held, cmd, cache, count, verified=None, during=None):
    # The browser can be busy between controller preflight and this call.
    # Resolve a source serial locally. No wall clock synchronization or
    # extension of the lease when the same image appears a second time.
    if cmd["action"] != "release":
        serial = cmd.get("observed")
        if type(serial) is not int or not count - len(cache) <= serial < count:
            return "expired_input"
        stamp, _, started = cache[serial-count]
        budget = .60
        if "reference" in cmd:
            # Only an independently rechecked visual target has the
            # locator budget. Equal later pixels never renew the original.
            if cmd["action"] != "click" or verified not in ("exact", "stable_target") or cmd["reference"] != stamp:
                return "expired_target"
            budget = 1.2
        # Direct coordinates come from the media unit, often hundreds of
        # milliseconds before admission. Keep both clocks. A locator click
        # already uses a separately checked point on the admission image.
        kind = cmd["action"]
        contact = (kind in ("click", "drag") or (kind == "hold" and "key" not in cmd)
                   or (kind == "move" and held.deadline is not None and not held.key))
        if contact and "reference" not in cmd:
            basis = cmd.get("basis")
            if type(basis) is not int or not count - len(cache) <= basis <= serial:
                return "expired_input"
            source = cache[basis-count]
            points = [cmd["at"], cmd["end"]] if kind == "drag" else [cmd["at"]]
            verdict = compare_targets(source, cache[-1], points)
            if verdict not in ("exact", "stable_target"):
                return verdict
            if time.monotonic() >= source[2] + 1.2:
                return "expired_input"
        now = time.monotonic()
        if not (now < started + budget and now < cache[-1][2] + .30):
            return "expired_input"
    return during(lambda: held.dispatch(cmd)) if during else held.dispatch(cmd)


def snapshot_payload(raw, source_jpeg):
    """Use only the cached observation. Never take another screenshot here."""
    if source_jpeg:
        return dict(jpeg=base64.b64encode(raw).decode())
    from PIL import Image
    buf = io.BytesIO()
    with Image.open(io.BytesIO(raw)) as image:
        image.save(buf, "PNG", compress_level=1)
    return dict(png=base64.b64encode(buf.getvalue()).decode())


def check_target(cache, reference, at, now):
    """Compare the existing actor frames only. Never move or infer the target."""
    prior = next((frame for frame in reversed(cache) if frame[0] == reference), None)
    if prior is None or now - prior[2] > 1.2 or now - cache[-1][2] > 0.38:
        return "expired_target"
    return compare_targets(prior, cache[-1], [at])


def compare_targets(prior, current, points):
    from PIL import Image, ImageChops, ImageStat
    for x, y in points:
        require(type(x) is type(y) is int and 0 <= x < 1280 and 0 <= y < 800, "Off screen")
    if prior[0] == current[0]:
        return "exact"
    old, new = (Image.open(io.BytesIO(frame[1])).convert("RGB") for frame in (prior, current))
    delta = ImageChops.difference(old, new)
    if any(delta.crop((x-80, y-80, x+80, y+80)).getbbox() for x, y in points):
        return "target_changed"
    if max(ImageStat.Stat(delta).mean) > 1:
        return "scene_changed"
    return "stable_target"


class HeldInput:
    """One short input lease. Only the browser thread touches Playwright."""
    def __init__(self, page, checkpoint=None):
        self.page = page
        self.checkpoint = checkpoint
        self.deadline = None
        self.key = None

    def release(self):
        if self.deadline is None:
            return False
        if self.key:
            self.page.keyboard.up(self.key)
        else:
            self.page.mouse.up()
        self.key = self.deadline = None
        return True

    def dispatch(self, cmd):
        kind = cmd["action"]
        if kind == "release":
            return None if self.release() else "nothing_held"
        if self.deadline is not None and kind != "move":
            return "release_required"
        if kind != "hold":
            act(self.page, cmd, self.checkpoint)
            return None
        if "key" in cmd:
            require(re.fullmatch("[a-zA-Z0-9]", cmd["key"]), "Disallowed hold")
            self.page.keyboard.down(cmd["key"])
            self.key = cmd["key"]
        else:
            act(self.page, dict(action="move", at=cmd["at"]))
            if self.checkpoint:
                self.checkpoint()
            self.page.mouse.down()
        self.deadline = time.monotonic() + 3

    def commands(self, stream):
        # Wake to release even when the controller is idle or disconnected.
        if isinstance(stream, int):
            stream = Requests(stream)
        try:
            while True:
                left = None if self.deadline is None else self.deadline - time.monotonic()
                if left is not None and left <= 0:
                    self.release()
                    send("released", reason="lease")
                    continue
                if not stream.queue:
                    if stream.closed:
                        return
                    stream.read(left)
                    continue
                yield stream.queue.popleft()
        finally:
            self.release()


def act(page, cmd, checkpoint=None):
    kind = cmd["action"]

    def point(key):
        x, y = cmd[key]
        require(type(x) is type(y) is int and 0 <= x < 1280 and 0 <= y < 800, "Off screen")
        return x, y

    if kind == "click":
        page.mouse.click(*point("at"))
    elif kind == "move":
        page.mouse.move(*point("at"))
    elif kind == "drag":
        start, end = point("at"), point("end")
        page.mouse.move(*start)
        if checkpoint:
            checkpoint()
        page.mouse.down()
        try:
            for i in range(1, 5):
                if checkpoint:
                    checkpoint()
                page.mouse.move(*(a + (b-a)*i/4 for a, b in zip(start, end)))
        finally:
            page.mouse.up()
    elif kind == "type":
        require(re.fullmatch(r"[a-zA-Z0-9 .,()+*/=:-]{1,24}", cmd["text"]), "Disallowed text")
        page.keyboard.type(cmd["text"])
    elif kind == "key":
        key = cmd["key"]
        require(key in ("Space","ArrowRight","ArrowLeft","ArrowUp","ArrowDown","Shift",
                        "Enter","Backspace","Tab","Escape") or
                (len(key) == 1 and key.isascii() and key.isalnum()), "Disallowed key")
        page.keyboard.press(key)
    else:
        raise ValueError("Unknown input")


def host(code, path, browser, audio, display=False):
    page = browser.new_page(viewport=VIEW, offline=True, accept_downloads=True)
    if display:
        if __package__:
            from .private_view import PrivateView
        else:
            from private_view import PrivateView
        view = PrivateView(page)
    else:
        view = None
    try:
        operate(code, path, browser, page, audio, view)
    finally:
        if view is not None:
            view.close()


def operate(code, path, browser, page, audio, view):
    prompt = lobby(page, path, code)
    original = page.url
    requests = Requests(sys.stdin.fileno())
    def current():
        return page.url == original and len(page.context.pages) == 1
    frames = BrowserFrames(page, requests, current, view)
    if view is None:
        page.screencast.start(on_frame=frames.frame, size=VIEW, quality=91)
    send("lobby", prompt=prompt, browser=browser.version, protocol=5 if view is None else 6,
         view_hash=hashlib.sha256(Path(__file__).with_name("private_view.py").read_bytes()).hexdigest() if view else None,
         operator_hash=hashlib.sha256(Path(__file__).read_bytes()).hexdigest())
    cache = frames.cache
    # A one-way cutoff in the operator. No score, selector, visibility or
    # successful-action hint goes to the model. Continue media through drain.
    terminal = False
    revoked = False
    download = page.locator("#rDownload" if code == "A1" else "#download")
    held = HeldInput(page, frames.checkpoint)
    for msg in held.commands(requests):
        kind = msg["type"]
        if kind in ("end", "settle", "release"):
            if held.release():
                send("released", reason=kind)
            if kind == "release":
                continue
        if kind == "end":
            break
        if kind == "settle":
            # Only the world clock can advance now. Polling never sends
            # observations back to a stopped actor or executes an action.
            revoked = True
            audio.clear()
            send("settled", visible=download.is_visible())
            continue
        require(not revoked, "Operator already revoked input")
        require(current(), "Left benchmark")
        if kind == "frame":
            frames.read()
            if not terminal and frames.n % 3 == 0 and frames.during(download.is_visible):
                terminal = True
                held.release()
                send("terminal")
        elif kind == "snapshot":
            frame = msg["frame"]
            raw = next((raw for digest, raw, _ in reversed(cache) if digest == frame), None)
            payload = snapshot_payload(raw, msg.get("sourceJPEG") is True) if raw else {}
            send("snapshot", frame=frame, **payload)
        elif kind == "listen":
            audio.set()
        elif kind == "input":
            require(audio.is_set() and frames.n > 0, "Input not active")
            if not terminal and frames.during(download.is_visible):
                terminal = True
                held.release()
                send("terminal")
            if terminal:
                send("retired", seq=msg["seq"])
                continue
            verified = None
            if "reference" in msg:
                require(msg["action"] == "click", "Only clicks can request a target check")
                verified = check_target(cache, msg["reference"], msg["at"], time.monotonic())
                if verified not in ("exact", "stable_target"):
                    send("blocked", seq=msg["seq"], reason=verified)
                    continue
            try:
                reason = frames.dispatch(held, msg, verified)
            except InterruptedError:
                # Partial gesture. Never issue a clean refusal or retry.
                send("interrupted", seq=msg["seq"])
                return
            if reason:
                send("blocked", seq=msg["seq"], reason=reason)
            else:
                send("posted", seq=msg["seq"], verified=verified, through=frames.n-1)
        else:
            raise ValueError("Bad command")
    else:
        return
    if view is None:
        page.screencast.stop()
    audio.clear()
    # Only after permanent revocation of input. No score signal to the actor.
    if page.url != original or not download.is_visible():
        send("incomplete")
        return
    with page.expect_download() as event:
        download.click()
    send("export", report=json.loads(event.value.path().read_bytes()))


def main(code, expected, capture_mode="browser"):
    require(capture_mode in ("browser", "display"), "Unknown capture mode")
    display = capture_mode == "display"
    root = Path(__file__).resolve().parent / "skydive-arena"
    require(code in TASKS and tree_hash(root) == expected, "Unregistered arena content")
    with sound() as gate, live_driver() as pw:
        browser = pw.chromium.launch(executable_path="/usr/bin/chromium", chromium_sandbox=True,
                                     headless=not display,
                                     args=["--window-position=0,0", "--window-size=1280,940"] if display else [],
                                     ignore_default_args=["--mute-audio"])
        try:
            host(code, root / "index.html", browser, gate, display)
        finally:
            browser.close()


if __name__ == "__main__":
    main(*sys.argv[1:])
