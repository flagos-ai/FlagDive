"""Private Linux browser operator. Browser sound only, no host microphone."""
import base64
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


def capture(page, enc, decoder, number):
    import av
    from playwright.sync_api import TimeoutError as CaptureTimeout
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
    ready_us = source_us()
    image, = decoder.decode(av.Packet(raw))
    require((image.width, image.height) == (1280,800), "Frame size changed")
    frame = image.reformat(format="yuv420p")
    frame.pts = number
    packet, = enc.encode(frame)
    digest = hashlib.sha256(raw).hexdigest()
    send("frame", serial=number, ready_us=ready_us, digest=digest, data=base64.b64encode(bytes(packet)).decode())
    return digest, raw, started


def remember(cache, frame):
    """Keep a contiguous suffix of timely source frames for input validation."""
    if time.monotonic() - frame[2] >= .30:
        cache.clear()
        return
    if cache and frame[2] - cache[-1][2] >= .30:
        cache.clear()
    cache.append(frame)
    del cache[:-13]


def dispatch_current(held, cmd, cache, count, verified=None):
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
        now = time.monotonic()
        if not (now < started + budget and now < cache[-1][2] + .30):
            return "expired_input"
    return held.dispatch(cmd)


def check_target(cache, reference, at, now):
    """Compare the existing actor frames only. Never move or infer the target."""
    from PIL import Image, ImageChops, ImageStat
    x, y = at
    require(type(x) is type(y) is int and 0 <= x < 1280 and 0 <= y < 800, "Off screen")
    prior = next((frame for frame in reversed(cache) if frame[0] == reference), None)
    if prior is None or now - prior[2] > 1.2 or now - cache[-1][2] > 0.38:
        return "expired_target"
    if reference == cache[-1][0]:
        return "exact"
    old, current = (Image.open(io.BytesIO(frame[1])).convert("RGB") for frame in (prior, cache[-1]))
    delta = ImageChops.difference(old, current)
    if delta.crop((x-80, y-80, x+80, y+80)).getbbox():
        return "target_changed"
    if max(ImageStat.Stat(delta).mean) > 1:
        return "scene_changed"
    return "stable_target"


class HeldInput:
    """One short input lease. Only the browser thread touches Playwright."""
    def __init__(self, page):
        self.page = page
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
            act(self.page, cmd)
            return None
        if "key" in cmd:
            require(re.fullmatch("[a-zA-Z0-9]", cmd["key"]), "Disallowed hold")
            self.page.keyboard.down(cmd["key"])
            self.key = cmd["key"]
        else:
            act(self.page, dict(action="move", at=cmd["at"]))
            self.page.mouse.down()
        self.deadline = time.monotonic() + 3

    def commands(self, fd):
        # Wake to release even when the controller is idle or disconnected.
        data = b""
        try:
            while True:
                left = None if self.deadline is None else self.deadline - time.monotonic()
                if left is not None and left <= 0:
                    self.release()
                    send("released", reason="lease")
                    continue
                if b"\n" not in data:
                    if not select.select([fd], [], [], left)[0]:
                        continue
                    chunk = os.read(fd, 4096)
                    if not chunk:
                        return
                    data += chunk
                    require(len(data) < 16384, "Oversize controller input")
                    continue
                line, data = data.split(b"\n", 1)
                yield json.loads(line)
        finally:
            self.release()


def act(page, cmd):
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
        page.mouse.down()
        try:
            # Mouse moves and capture share a synchronous browser driver.
            # Keep quarter points on the segment without blocking 12 ticks.
            page.mouse.move(*end, steps=4)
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


def host(code, path, browser, audio):
    page = browser.new_page(viewport=VIEW, offline=True, accept_downloads=True)
    prompt = lobby(page, path, code)
    original = page.url
    import av
    enc = encoder()
    decoder = av.CodecContext.create("mjpeg","r")
    send("lobby", prompt=prompt, browser=browser.version, protocol=4,
         operator_hash=hashlib.sha256(Path(__file__).read_bytes()).hexdigest())
    n = 0
    cache = []
    # A one-way cutoff in the operator. No score, selector, visibility or
    # successful-action hint goes to the model. Continue media through drain.
    terminal = False
    revoked = False
    download = page.locator("#rDownload" if code == "A1" else "#download")
    held = HeldInput(page)
    for msg in held.commands(sys.stdin.fileno()):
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
        require(page.url == original and len(page.context.pages) == 1, "Left benchmark")
        if kind == "frame":
            remember(cache, capture(page, enc, decoder, n))
            n += 1
            if not terminal and n % 3 == 0 and download.is_visible():
                terminal = True
                held.release()
                send("terminal")
        elif kind == "snapshot":
            from PIL import Image
            frame = msg["frame"]
            raw = next((raw for digest, raw, _ in reversed(cache) if digest == frame), None)
            if raw:
                buf = io.BytesIO()
                Image.open(io.BytesIO(raw)).save(buf, "PNG", compress_level=1)
                send("snapshot", frame=frame, png=base64.b64encode(buf.getvalue()).decode())
            else:
                send("snapshot", frame=frame)
        elif kind == "listen":
            audio.set()
        elif kind == "input":
            require(audio.is_set() and n > 0, "Input not active")
            if not terminal and download.is_visible():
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
            reason = dispatch_current(held, msg, cache, n, verified)
            if reason:
                send("blocked", seq=msg["seq"], reason=reason)
            else:
                send("posted", seq=msg["seq"], verified=verified)
        else:
            raise ValueError("Bad command")
    else:
        return
    audio.clear()
    # Only after permanent revocation of input. No score signal to the actor.
    if page.url != original or not download.is_visible():
        send("incomplete")
        return
    with page.expect_download() as event:
        download.click()
    send("export", report=json.loads(event.value.path().read_bytes()))


def main(code, expected):
    root = Path(__file__).resolve().parent / "skydive-arena"
    require(code in TASKS and tree_hash(root) == expected, "Unregistered arena content")
    with sound() as gate, live_driver() as pw:
        browser = pw.chromium.launch(executable_path="/usr/bin/chromium", chromium_sandbox=True,
                                     ignore_default_args=["--mute-audio"])
        try:
            host(code, root / "index.html", browser, gate)
        finally:
            browser.close()


if __name__ == "__main__":
    main(*sys.argv[1:])
