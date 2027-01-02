"""Local transport control. Real browser, pipes and H.264 peers, without a model or guest."""
import asyncio
import base64
import io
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


def pixel_fixture(page, *_):
    # A disposable page. Never load Arena or produce a score or task report.
    page.set_content("""<style>body{margin:0}div{position:absolute;background:black;
        width:48px;height:48px}</style><div></div>
        <a id="download" hidden style="color:#888" download="probe.json">Save</a><script>
        window.points=[];
        const box=document.querySelector('div'),link=document.querySelector('a');
        function place(){
          const n=points.length;
          box.style.left=(30+(743*n)%1150)+'px';
          box.style.top=(28+(323*n)%685)+'px';
        }
        place();
        addEventListener('pointerup', e=>{
          if(e.target===link)return;
          if(!e.isTrusted || e.target!==box){points.push(null);return}
          points.push([e.clientX,e.clientY]);
          place();
          if(points.length===6){
            link.href='data:application/json,'+encodeURIComponent(JSON.stringify({kind:'offline-control'}));
            link.hidden=false;
          }
        });
        </script>""")
    return "Offline pixel control"


def center(data, size=(1280,800)):
    from PIL import Image
    with Image.open(io.BytesIO(data)) as image:
        assert image.size == size
        bounds = image.convert('L').point(lambda x: 255 if x < 48 else 0).getbbox()
        assert bounds, "Marker missing"
        left, top, right, bottom = bounds
        scale = 1280 / image.width
        assert abs((right-left)*scale-48) <= 2 and abs((bottom-top)*scale-48) <= 2, "Unexpected marker dimensions"
        return [round((left+right)*scale/2), round((top+bottom)*scale/2)]


def operator(pixels=False):
    originals = []
    encode = host.encode
    def remember(raw, enc, decoder, number, started):
        assert number == len(originals) < 256
        originals.append(raw)
        return encode(raw, enc, decoder, number, started)
    with host.live_driver() as driver, driver.chromium.launch() as browser, \
            patch.object(host, "lobby", pixel_fixture if pixels else fixture), \
            patch.object(host, "encode", remember if pixels else encode):
        host.host("offline", None, browser, threading.Event())
        host.send("points", value=browser.contexts[0].pages[0].evaluate("window.points"))
        if pixels:
            host.send("centers", value=list(map(center, originals)))


async def control(captures, pixels=False, standard=False):
    proc = await asyncio.create_subprocess_exec(sys.executable, "-Bu", __file__, "--operator",
        *(["--pixels"] if pixels else []),
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, limit=2**21)
    left, right = [RTCPeerConnection(RTCConfiguration(iceServers=[])) for _ in range(2)]
    surface = SimpleNamespace(stdin=proc.stdin, stdout=asyncio.StreamReader())
    failed = asyncio.get_running_loop().create_future()
    tx = peer.Desktop(surface, peer.line(dict(type="frame")), failed)
    rx = peer.Latest(arena=True, standard=standard)
    receipts, slots, points, ends, tasks = [], [], [], [], []
    originals, observed, dispositions = [], [], []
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
            elif pixels and kind == "centers":
                originals.extend(msg["value"])
            elif pixels and kind == "terminal":
                assert not dispositions
                dispositions.append(kind)
                # The host must revoke input even if a request was already in transit.
                proc.stdin.write(peer.line(dict(type="input", seq=7, action="click",
                                                at=[100, 100], observed=rx.previous, basis=rx.previous)))
            elif pixels and kind == "retired":
                assert msg["seq"] == 7 and dispositions == ["terminal"]
                dispositions.append(kind)
            elif pixels and kind == "export":
                assert msg["report"] == {"kind":"offline-control"}
                dispositions.append(kind)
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
            append = await rx.at_slot(dc, i, i*100)
            if pixels:
                assert append["sglang"]["t_ms"] == i*100
                observed.append(center(base64.b64decode(append["image"]), rx.model_size))
            if i in range(5, 90, 15):
                assert len(receipts) == len(ends) and rx.previous > max(receipts, default=-1)
                ends.append(observed[-1] if pixels else [900, 200 + 40*len(ends)])
                action = dict(action="click", at=ends[-1]) if pixels else dict(
                    action="drag", at=[100, 120], end=ends[-1])
                proc.stdin.write(peer.line(dict(type="input", seq=len(ends), **action,
                                                observed=rx.previous, basis=rx.previous)))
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
        if pixels:
            assert dispositions == ["terminal", "retired", "export"]
            assert len(set(map(tuple, originals))) == 7
            errors = [max(abs(a-b) for a,b in zip(originals[slot["capture_id"]], actual))
                      for slot,actual in zip(slots, observed)]
            assert len(errors)==100 and max(errors)<=1
            print(json.dumps(dict(model_size=rx.model_size, comparisons=len(errors), max_axis_error=max(errors),
                                  controls=dispositions)))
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
    from argparse import ArgumentParser
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--operator',action='store_true')
    parser.add_argument('--pixels',action='store_true')
    parser.add_argument('--standard',action='store_true')
    args = parser.parse_args()
    if args.standard and not args.pixels:
        parser.error('--standard requires --pixels')
    if args.operator:
        operator(args.pixels)
    else:
        captures = []
        with patch.object(peer, "emit", captures.append):
            asyncio.run(asyncio.wait_for(control(captures, args.pixels, args.standard), 30))
