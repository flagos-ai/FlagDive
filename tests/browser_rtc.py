"""Local transport control. Real browser, pipes and H.264 peers, without a model or guest."""
import asyncio
import base64
import json
import sys
import threading
import time
from types import SimpleNamespace
from unittest.mock import patch

from aiortc import RTCConfiguration, RTCPeerConnection, RTCRtpSender

from benchmarks import host
from FlagDive.rtc import peer


def fixture(page, *_):
    page.set_content('<canvas width="1200" height="700"></canvas>')
    page.evaluate("""() => {
        const ctx = document.querySelector("canvas").getContext("2d");
        window.points = [];
        addEventListener("pointerup", e => points.push([e.clientX, e.clientY]));
        let x = 0;
        function tick() {
            ctx.clearRect(0,0,1200,700);
            ctx.fillRect((x++ * 11) % 1100, 50, 80, 80);
            const until = performance.now() + 50;
            while (performance.now() < until) {}
            requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
    }""")
    return "Offline transport control"


def operator():
    with host.live_driver() as driver, driver.chromium.launch() as browser, patch.object(host, "lobby", fixture):
        host.host("offline", None, browser, threading.Event())
        host.send("points", value=browser.contexts[0].pages[0].evaluate("window.points"))


async def control(captures):
    proc = await asyncio.create_subprocess_exec(sys.executable, "-Bu", __file__, "--operator",
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, limit=2**21)
    left, right = [RTCPeerConnection(RTCConfiguration(iceServers=[])) for _ in range(2)]
    surface = SimpleNamespace(stdin=proc.stdin, stdout=asyncio.StreamReader())
    failed = asyncio.get_running_loop().create_future()
    tx = peer.Desktop(surface, peer.line(dict(type="frame")), failed)
    rx = peer.Latest(arena=True)
    receipts, slots, points, ends, tasks = [], [], [], [], []
    ready = asyncio.Event()

    async def bridge():
        async for raw in proc.stdout:
            msg = json.loads(raw)
            kind = msg["type"]
            if kind == "frame":
                packet = base64.b64decode(msg["data"])
                surface.stdout.feed_data(peer.line(dict(app="Chromium", bytes=len(packet),
                    stamp=msg["digest"], serial=msg["serial"])) + packet)
            elif kind == "posted":
                assert msg["seq"] == len(receipts)+1
                receipts.append(msg["through"])
            elif kind == "points":
                points.extend(msg["value"])
            elif kind == "lobby":
                ready.set()
            elif kind in ("blocked", "retired"):
                raise AssertionError(("drag withheld", kind, msg.get("reason"), msg.get("seq")))
            else:
                assert kind == "incomplete", kind

    @right.on("track")
    def incoming(track):
        tasks.append(asyncio.create_task(rx.consume(track)))

    dc = right.createDataChannel("timing", ordered=True)

    @left.on("datachannel")
    def telemetry(channel):
        channel.on("message", lambda data: slots.append(json.loads(data)))

    pump = asyncio.create_task(bridge())
    try:
        await ready.wait()
        transceiver = left.addTransceiver(tx, direction="sendonly")
        transceiver.setCodecPreferences([c for c in RTCRtpSender.getCapabilities("video").codecs
                                         if c.mimeType in ("video/H264", "video/rtx")])
        # The offer must include the data channel.
        left.createDataChannel("control")
        await left.setLocalDescription(await left.createOffer())
        await right.setRemoteDescription(left.localDescription)
        await right.setLocalDescription(await right.createAnswer())
        await left.setRemoteDescription(right.localDescription)
        await rx.ready.wait()
        while dc.readyState != "open":
            await asyncio.sleep(.01)
        proc.stdin.write(peer.line(dict(type="listen")))
        start = time.monotonic()
        for i in range(100):
            await asyncio.sleep(max(0, start + i/10 - time.monotonic()))
            # A failed bridge stops forwarding frames. Report its cause
            # before a secondary stale-video error hides the first failure.
            if pump.done():
                pump.result()
                raise AssertionError("operator closed before the last video slot")
            await rx.at_slot(dc, i, i*100)
            if i in range(5, 90, 15):
                assert len(receipts) == len(ends) and rx.previous > max(receipts, default=-1)
                ends.append([900, 200 + 40*len(ends)])
                proc.stdin.write(peer.line(dict(type="input", seq=len(ends), action="drag",
                    at=[100, 120], end=ends[-1], observed=rx.previous, basis=rx.previous)))
        for _ in range(100):
            if len(slots) >= 100:
                break
            await asyncio.sleep(.01)
        assert not failed.done() and len(receipts) == len(ends) == 6
        assert len(slots) == 100 and all(s["type"] == "rtc.slot" and s["index"] == i
                                      for i, s in enumerate(slots))
        assert all(c["id"] == c["serial"] == i for i, c in enumerate(captures))
        assert all(0 <= s["capture_id"] < len(captures) for s in slots)
        tx.stop()
        proc.stdin.write(peer.line(dict(type="end")))
        await pump
        assert await proc.wait() == 0 and points == ends
        print(json.dumps(dict(slots=len(slots), held=sum(s["held"] for s in slots),
            capture_max_ms=max(c["capture_ms"] for c in captures),
            receiver_age_max_ms=max(s["rx_age_ms"] for s in slots),
            decoded=rx.count, posted=len(receipts), endpoints=len(points),
            distinct=len({s["capture_id"] for s in slots}))))
    finally:
        await asyncio.gather(left.close(), right.close())
        for task in tasks + [pump]:
            task.cancel()
        await asyncio.gather(*tasks, pump, return_exceptions=True)
        if proc.returncode is None:
            proc.stdin.close()
            await asyncio.wait_for(proc.wait(), 5)


if __name__ == "__main__":
    if sys.argv[1:] == ["--operator"]:
        operator()
    else:
        captures = []
        with patch.object(peer, "emit", captures.append):
            asyncio.run(asyncio.wait_for(control(captures), 30))
