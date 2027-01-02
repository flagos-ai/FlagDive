"""Opt-in native writer regression on disposable TextEdit files. No model or network."""
import argparse
import json
import os
from pathlib import Path
import secrets
import subprocess as sp
import threading
import time

BUILD = Path(__file__).resolve().parents[1] / ".build"
CURRENT = BUILD / "SurfaceRTC"


def run(*args, data=b"", timeout=5):
    return sp.run(args, input=data, capture_output=True, timeout=timeout)


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def binding(kind, file):
    for _ in range(10):
        time.sleep(.20)
        result = run(CURRENT, "--bind-pixels", kind, file.name)
        if not result.returncode:
            return json.loads(result.stdout)
    raise RuntimeError("Foreground binding failed")


def capture(manifest, kind="draft"):
    # Read a stamp from the actual isolated SCStream. Drop every H.264 payload.
    with sp.Popen([CURRENT, manifest, "--pixels", "--rtc"], stdin=sp.PIPE, stdout=sp.PIPE) as child:
        watchdog = threading.Timer(6, child.kill)
        watchdog.start()
        try:
            for _ in range(27):
                child.stdin.write(b"next\n")
                child.stdin.flush()
                header = json.loads(child.stdout.readline())
                check(len(child.stdout.read(header["bytes"])) == header["bytes"], "Missing frame")
                if header.get("app") == kind:
                    return header["stamp"]
                time.sleep(.10)
            raise RuntimeError("No isolated frame: " + str(header.get("reason")))
        finally:
            child.stdin.close()
            child.wait()
            watchdog.cancel()


def switch_trial(root, count):
    """One continuous Command-Tab test. No private document names or window IDs in output."""
    tag = secrets.token_hex(5)
    files = {"draft": root / ("Draft-" + tag + ".txt"), "finder": root / ("Inputs-" + tag)}
    files["draft"].write_bytes(b"")
    files["finder"].mkdir()
    sample = files["finder"] / ("Sample-" + str(1000 + secrets.randbelow(9000)) + ".txt")
    sample.write_text("fixture")
    order = list(files)
    if secrets.randbits(1):
        order.reverse()
    manifest = root / "grants.json"
    grants, stamps = {}, {}
    try:
        for kind in order:
            app = "com.apple.TextEdit" if kind == "draft" else "com.apple.finder"
            run("open", "-b", app, files[kind]).check_returncode()
            grants[kind] = binding(kind, files[kind])
            manifest.write_text(json.dumps(list(grants.values())))
            stamps[kind] = capture(manifest, kind)

        def send(kind, **action):
            return run(CURRENT, "--pixel-input", manifest,
                       data=json.dumps(dict(action, stamp=stamps[kind])).encode())

        target, source = order
        for index in range(count):
            time.sleep(.60)
            stale = send(target, action="preflight")
            check(stale.returncode == 1 and stale.stdout.strip() == b"wrongDocument", "Wrong-window check")
            stamps[source] = capture(manifest, source)
            send(source, action="preflight").check_returncode()
            start = time.monotonic()
            send(source, action="key", key="cmd+tab").check_returncode()
            check(binding(target, files[target]) == grants[target], "Changed binding")
            elapsed = round((time.monotonic() - start)*1000)
            print(json.dumps(dict(index=index, source=source, target=target, binding_ms=elapsed)), flush=True)
            target, source = source, target
    finally:
        run(BUILD / "CloseTrial", root, tag, sample.name, timeout=15).check_returncode()


def trial(root, reference, protected):
    tag = secrets.token_hex(5)
    root.mkdir()
    file = root / ("Draft-" + tag + ".txt")
    file.write_bytes(b"")
    manifest = root / "grants.json"
    # Keep text-service suggestions independent from the HID experiment.
    seed, first, stale = (str(10**11 + secrets.randbelow(9*10**11)) for _ in range(3))
    check(len({seed, first, stale}) == 3, "Indistinguishable markers")
    writer = CURRENT if protected else reference
    select = dict(action="key", key="cmd+a")
    try:
        run("open", "-b", "com.apple.TextEdit", file).check_returncode()
        grant = binding("draft", file)
        manifest.write_text(json.dumps([grant]))
        stamp = capture(manifest)

        def post(binary, **action):
            result = run(binary, "--pixel-input", manifest, data=json.dumps(dict(action, stamp=stamp)).encode())
            if result.returncode and action.get("text") != stale:
                raise RuntimeError("Unexpected writer stop: " + result.stdout.decode()[:40])
            return result

        def judge(action="readback", **extra):
            request = dict(app="com.apple.TextEdit", path=str(file), action=action,
                           pid=grant["pid"], window=str(grant["number"]), **extra)
            result = run(BUILD / "Accessibility", root, data=json.dumps(request).encode())
            result.check_returncode()
            row = json.loads(result.stdout)
            check(row.get("front") and row["window"] == str(grant["number"]), "Window changed")
            return row["text"]

        # The old driver posts at the HID tap. It simulates an independent
        # actor, never a physical user. Only recognized private markers may be saved.
        post(writer, action="type", text=seed).check_returncode()
        time.sleep(.65)
        check(judge() == seed, "First input failed")
        post(writer, **select).check_returncode()
        time.sleep(.65)
        post(writer, action="type", text=first).check_returncode()
        time.sleep(.65)
        check(judge() == first, "Select-all and replacement failed")
        post(reference, **select).check_returncode()
        time.sleep(.70)
        start = time.monotonic()
        outcome = post(writer, action="type", text=stale)
        elapsed = round(1000*(time.monotonic()-start))
        time.sleep(.65)
        actual = judge()
        check(actual in (first, stale), "Unexpected draft, leaving window open")
        evidence = dict(arm="checked" if protected else "reference", stable=True,
                        stale_written=actual == stale, rejected=outcome.stdout.strip() == b"inputChanged",
                        exit=outcome.returncode, writer_ms=elapsed)
        # Judge and cleanup only. Never use AX as a fallback input path.
        judge("save", text=actual)
        check(file.read_text() == actual, "Cleanup save failed")
        return evidence
    finally:
        close = run(BUILD / "CloseTrial", root, tag, "Sample-1234.txt", timeout=15)
        check(not close.returncode and b"remaining 0" in close.stdout, "Unverified cleanup, stop")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--reference", type=Path)
    mode.add_argument("--switches", type=int, choices=range(1, 51))
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--pairs", default=1, type=int, choices=range(1, 51))
    args = parser.parse_args()
    os.umask(0o077)
    out = args.out.resolve()
    out.mkdir()
    if args.switches:
        switch_trial(out, args.switches)
        raise SystemExit(0)
    for i in range(args.pairs):
        for j in range(2):
            protected = (i+j) % 2 == 0
            row = trial(out / f"{i:02}-{j}", args.reference.resolve(), protected)
            print(json.dumps(dict(pair=i, **row)), flush=True)
            check(row["rejected"] == protected and row["stale_written"] != protected
                  and row["exit"] == int(protected), "Unexpected writer result")
