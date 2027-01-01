"""Private Linux browser operator. Browser sound only, no host microphone."""
import base64
from contextlib import contextmanager
from fractions import Fraction
import hashlib
import json
import os
import io
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time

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


def send(kind, **data):
    with lock:
        print(json.dumps(dict(type=kind, **data), separators=(",", ":")), flush=True)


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

                    def pump():
                        while len(pcm := recorder.stdout.read(640)) == 640:
                            if gate.is_set():
                                send("pcm", data=base64.b64encode(pcm).decode())
                    thread = threading.Thread(target=pump, daemon=True)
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


def capture(page, enc, decoder, number):
    import av
    raw = page.screenshot(type="jpeg", quality=91, timeout=1200)
    image, = decoder.decode(av.Packet(raw))
    require((image.width, image.height) == (1280,800), "Frame size changed")
    frame = image.reformat(format="yuv420p")
    frame.pts = number
    packet, = enc.encode(frame)
    digest = hashlib.sha256(raw).hexdigest()
    send("frame", serial=number, digest=digest, data=base64.b64encode(bytes(packet)).decode())
    return digest, raw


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
        page.mouse.move(*point("at"))
        page.mouse.down()
        try:
            page.mouse.move(*point("end"), steps=12)
        finally:
            page.mouse.up()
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
    send("lobby", prompt=prompt, browser=browser.version)
    n = 0
    cache = []
    # A one-way cutoff in the operator. No score, selector, visibility or
    # successful-action hint goes to the model. Continue media through drain.
    terminal = False
    revoked = False
    download = page.locator("#rDownload" if code == "A1" else "#download")
    for line in sys.stdin:
        msg = json.loads(line)
        kind = msg["type"]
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
            cache.append(capture(page, enc, decoder, n))
            cache = cache[-6:]
            n += 1
            if not terminal and n % 3 == 0 and download.is_visible():
                terminal = True
                send("terminal")
        elif kind == "snapshot":
            from PIL import Image
            frame = msg["frame"]
            raw = dict(cache).get(frame)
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
                send("terminal")
            if terminal:
                send("retired", seq=msg["seq"])
                continue
            act(page, msg)
            send("posted", seq=msg["seq"])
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
    from playwright.sync_api import sync_playwright
    root = Path(__file__).resolve().parent / "skydive-arena"
    require(code in TASKS and tree_hash(root) == expected, "Unregistered arena content")
    with sound() as gate, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path="/usr/bin/chromium", chromium_sandbox=True,
                                     ignore_default_args=["--mute-audio"])
        try:
            host(code, root / "index.html", browser, gate)
        finally:
            browser.close()


if __name__ == "__main__":
    main(*sys.argv[1:])
