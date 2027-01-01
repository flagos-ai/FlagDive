"""One Mac, one authenticated Octopus session, one fixed MiniCPM endpoint.

Only SDP travels over SSH. H.264 is a WebRTC video track. Original 20 ms
PCM packets, slot timestamps and Realtime events use the ordered data channel.
Never log SDP, ICE credentials, frame payloads or local window paths.
"""
import argparse
import asyncio
import base64
import io
import ipaddress
import json
import socket
import sys
import time
from fractions import Fraction

import av
from aiortc import (RTCBundlePolicy, RTCConfiguration, RTCPeerConnection,
                    RTCRtpSender, RTCSessionDescription, VideoStreamTrack)
from aiortc.mediastreams import MediaStreamError
from websockets.asyncio.client import connect

def lan(value):
    address = ipaddress.IPv4Address(value)
    if not any(address in ipaddress.ip_network(cidr) for cidr in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")):
        raise ValueError("a private LAN address is required")
    return str(address)


BACKEND = "ws://127.0.0.1:51277/v1/realtime?model=MiniCPM-o-5_5"
HZ = 10
TICKS = 90000 // HZ
MAX_QUEUE = 1024 * 1024


def check(ok, why):
    if not ok:
        raise ValueError(why)


def line(message):
    return (json.dumps(message, separators=(",", ":")) + "\n").encode()


def emit(message):
    sys.stdout.buffer.write(line(message))
    sys.stdout.buffer.flush()


async def standard_input():
    reader = asyncio.StreamReader(limit=2**21)
    await asyncio.get_running_loop().connect_read_pipe(
        lambda: asyncio.StreamReaderProtocol(reader), sys.stdin.buffer)
    return reader


def peer():
    return RTCPeerConnection(RTCConfiguration(iceServers=[], bundlePolicy=RTCBundlePolicy.MAX_BUNDLE))


def local_description(pc, ip):
    # Only advertise the LAN host candidate. No external STUN or TURN.
    kept = []
    for row in pc.localDescription.sdp.splitlines():
        if row.startswith("a=candidate:"):
            cols = row.split()
            if cols[4] != ip or cols[2].lower() != "udp" or cols[7] != "host":
                continue
        elif row.startswith("c=IN "):
            row = "c=IN IP4 " + ip
        kept.append(row)
    check(any(s.startswith("a=candidate:") for s in kept), "no LAN candidate")
    return {"sdp": "\r\n".join(kept) + "\r\n", "type": pc.localDescription.type}


def send(channel, data):
    check(channel.readyState == "open", "data channel closed")
    check(channel.bufferedAmount <= MAX_QUEUE, "data channel backlog")
    channel.send(data if isinstance(data, (str, bytes)) else json.dumps(data, separators=(",", ":")))


def jpeg(frame, arena=False):
    if arena:
        # The receiver groups 10 images and 1 s of PCM in a 1 MiB chunk.
        # Keep native dimensions even on a busy screen. Never drop a slot.
        image = frame.to_image()
        for quality in (88, 78, 65, 50, 35, 20):
            output = io.BytesIO()
            image.save(output, "JPEG", quality=quality, subsampling=2)
            if output.tell() <= 95_000:
                return output.getvalue()
        raise ValueError("Arena frame over chunk budget")
    buffer = io.BytesIO()
    frame.to_image().save(buffer, "JPEG", quality=89, subsampling=0)
    data = buffer.getvalue()
    check(len(data) <= 524288, "JPEG too large")
    return data


class Latest:
    """Always drain the video track. A slow model cannot create a video FIFO."""
    def __init__(self, arena=False, standard=False):
        self.arena = arena
        self.size = (1280, 800) if arena else (980, 752)
        # Same viewport and pointing geometry. The stock receiver rejects
        # the larger JPEG. Keep the two input profiles separate in reports.
        self.model_size = (1024, 640) if arena and standard else self.size
        self.ready = asyncio.Event()
        self.count = 0
        self.previous = -1
        self.id = -1
        self.first = None
        self.last = None

    async def consume(self, track):
        check(track.kind == "video", "unexpected track")
        while True:
            frame = await track.recv()
            check((frame.width, frame.height) == self.size, "video dimensions")
            idx = round(frame.pts * frame.time_base * HZ)
            check(idx > self.id, "RTP ordering")
            self.frame = frame
            self.id = idx
            self.count += 1
            self.last = time.monotonic()
            if self.first is None:
                self.first = self.last
            self.ready.set()

    async def at_slot(self, channel, index, media_ms):
        # A small amount of RTP jitter is cheaper to absorb here than by
        # repeating a frame. Never block audio for a full frame interval.
        if self.previous == self.id:
            self.ready.clear()
            try:
                await asyncio.wait_for(self.ready.wait(), .018)
            except TimeoutError:
                pass
        age = time.monotonic() - self.last
        gap = None
        if self.arena and age >= .38:
            # Do not feed a stale image after a brief capture hiccup. Keep
            # the browser running, allow one bounded wait for a new RTP id.
            gap = time.monotonic()
            send(channel, dict(type="rtc.gap", index=index, last=self.id, rx_age_ms=round(age*1000)))
            self.ready.clear()
            try:
                await asyncio.wait_for(self.ready.wait(), .60)
            except TimeoutError:
                pass
            age = time.monotonic() - self.last
        check(age < .38, "video stalled")
        idx, count, at, raw = self.id, self.count, self.last, self.frame
        if self.size != self.model_size:
            raw = await asyncio.to_thread(raw.reformat, *self.model_size)
        data = await asyncio.to_thread(jpeg, raw, self.arena)
        info = dict(type="rtc.slot", index=index, t_ms=media_ms, capture_id=idx,
                    received=count, rx_ms=round((at-self.first)*1000),
                    rx_age_ms=round(age*1000), held=idx == self.previous, bytes=len(data))
        if self.arena:
            info["model_size"] = list(self.model_size)
            if gap is not None:
                info["wait_ms"] = round((at-gap)*1000)
        self.previous = idx
        send(channel, info)
        return dict(type="sglang.input_image.append", event_id="frame-"+str(index),
                    image=base64.b64encode(data).decode(), sglang={"t_ms": media_ms})


async def upload(ws, channel, queue, video, turn=None, omni=False, short_units=False):
    hz = frames = packets = events = 0
    reminders = set()
    prompted = False
    desktop = False
    while True:
        data = await queue.get()
        if isinstance(data, bytes):
            check(len(data) == 640 and hz and frames == packets * hz // 50 + 1, "PCM timing")
            msg = dict(type="input_audio_buffer.append", audio=base64.b64encode(data).decode())
            if omni:
                msg["sglang"] = dict(seq=packets, t_start_ms=packets*20)
            packets += 1
        else:
            msg = json.loads(data)
            kind = msg["type"]
            if kind == "rtc.rotate":
                check(turn is not None and 0 <= turn < 5 and
                      type(msg.get("turn")) is int and msg["turn"] == turn + 1,
                      "invalid turn boundary")
                return turn + 1
            if kind == "session.update":
                check(not hz, "reconfiguration")
                cfg = msg["session"]["sglang"]
                desktop = any(t.get("name") in ("save_text", "save_table", "calculate_and_save")
                              for t in msg["session"].get("tools", []))
                stack = cfg["stack_frames"]
                if short_units:
                    unit_ms = cfg["timebase"]["native_unit_ms"]
                    check(omni and unit_ms in (500, 200, 100) and stack * 1000 == HZ * unit_ms,
                          "short unit stack")
                    hz = HZ
                else:
                    check(stack in (1, 5, 10), "stack rate")
                    hz = stack
            elif kind == "rtc.sample":
                check(hz and msg["index"] == frames and
                      msg["t_ms"] == packets*20 == frames*1000//hz, "slot timing")
                msg = await video.at_slot(channel, frames, packets*20)
                frames += 1
            elif kind in ("rtc.stage", "rtc.resume"):
                check(omni and desktop and hz and kind not in reminders and len(msg) == 1, "invalid reminder")
                reminders.add(kind)
                text = ("来源窗口已在前台，不要重复切换。继续听，记住信息。已听到完整算式可直接按键。暂不写入文稿。"
                        if kind == "rtc.stage" else
                        "用户已说完。之前已切换窗口，尚未保存。请根据完整语音和观察立即调用工具继续完成任务，禁止口述。")
                msg = dict(type="conversation.item.create", item=dict(
                    type="message", role="system", content=[dict(type="input_text", text=text)]))
            elif kind in ("rtc.remind", "rtc.speech_end", "rtc.focus", "rtc.retry"):
                check(omni and hz and kind not in reminders and len(msg) == 1, "invalid reminder")
                reminders.add(kind)
                # Fixed requests only. Never forward caller text or tool arguments.
                text = {
                    "rtc.speech_end": "用户指令已说完。到目前为止没有执行任何操作。请根据完整指令和最新画面，立即重新调用第一步工具，不要复述。",
                    "rtc.remind": "继续调用工具完成未做的操作。若已保存则不要重复。禁止解释。" if desktop else "请根据原指令、工具回执和最新画面继续。已执行的动作不要重复。若已完成，调用 finish 核验。",
                    "rtc.retry": "上次操作被拒，未执行。看最新画面和原指令，重新判断未完成的部分，直接调用下一步可用工具。不要重复已成功的操作，不要复述。",
                    "rtc.focus": "窗口已切换。请核对新画面和原指令。被拒绝的操作没有执行，已成功的不要重复。立即调用下一步工具，全部完成才调用 finish。",
                }[kind]
                msg = dict(type="conversation.item.create", item=dict(
                    type="message", role="system", content=[dict(type="input_text", text=text)]))
            elif kind == "conversation.item.create":
                item = msg["item"]
                if item["type"] == "message":
                    parts = item.get("content")
                    check(getattr(video, "arena", False) and not prompted and hz and not packets and
                          item.get("role") == "user" and isinstance(parts, list) and len(parts) == 1 and
                          parts[0].get("type") == "input_text" and isinstance(parts[0].get("text"), str)
                          and 0 < len(parts[0]["text"]) < 8000, "unsupported brief")
                    prompted = True
                else:
                    check(item["type"] == "function_call_output", "unsupported item")
            else:
                check(kind in ("sglang.input_audio.end", "session.close"), "unsupported event")
        if omni:
            msg.setdefault("event_id", f"rtc-{events}")
            events += 1
        await ws.send(json.dumps(msg, separators=(",", ":")))


async def download(ws, channel, pc):
    async for data in ws:
        check(isinstance(data, str), "non-JSON model reply")
        if json.loads(data)["type"] == "session.closed":
            report = await pc.getStats()
            for item in report.values():
                if item.type == "inbound-rtp" and item.kind == "video":
                    send(channel, dict(type="rtc.rtp", packets=item.packetsReceived,
                                       lost=item.packetsLost, jitter_s=item.jitter))
            send(channel, data)
            # Wait for Mac EOF on the signalling pipe. Don't race the final SCTP send.
            await asyncio.Future()
        send(channel, data)
    raise ConnectionError("early backend close")


async def model_sessions(channel, queue, video, pc, rotate=False, omni=False, native76=False, short_units=False):
    """Keep one media track. A turn boundary orders both SCTP directions.

    Neither a tool nor a packet from a retired WS can cross the marker.
    The client does not send the next session.update until session.created.
    """
    backend = BACKEND.replace(":51277/", ":51278/" if omni else ":51276/") if (omni or native76) else BACKEND
    if short_units:
        check(omni and not rotate and not native76, "invalid cadence route")
        backend = BACKEND.replace(":51277/", ":51281/")
    turn = 0 if rotate else None
    while True:
        async with connect(backend, proxy=None, compression=None, open_timeout=10 if native76 else 5,
                           close_timeout=1, max_size=2097152) as ws:
            if rotate:
                send(channel, dict(type="rtc.turn", turn=turn))
            up = asyncio.create_task(upload(ws, channel, queue, video, turn, omni, short_units))
            down = asyncio.create_task(download(ws, channel, pc))
            try:
                done, _ = await asyncio.wait([up, down], return_when=asyncio.FIRST_COMPLETED)
                if down in done:
                    down.result()
                    return
                turn = up.result()
                check(rotate and turn is not None, "unexpected upload close")
            finally:
                up.cancel()
                down.cancel()
                await asyncio.gather(up, down, return_exceptions=True)


async def receive(host, rotate=False, omni=False, native76=False, short_units=False, arena=False):
    reader = await standard_input()
    pc = peer()
    offer = json.loads(await asyncio.wait_for(reader.readline(), 10))
    video = Latest(arena, standard=not omni)
    connected = asyncio.Event()
    disconnected = asyncio.Event()
    queue = asyncio.Queue(maxsize=64)
    channel = None
    tasks = []

    @pc.on("track")
    def track_ready(track):
        tasks.append(asyncio.create_task(video.consume(track)))

    @pc.on("connectionstatechange")
    def state_changed():
        if pc.connectionState in ("closed", "failed"):
            disconnected.set()

    @pc.on("datachannel")
    def on_data(dc):
        nonlocal channel
        if dc.label != "realtime" or channel is not None:
            disconnected.set()
            return
        channel = dc
        connected.set()

        @dc.on("message")
        def enqueue(message):
            if queue.full():
                disconnected.set()
            else:
                queue.put_nowait(message)

    try:
        await pc.setRemoteDescription(RTCSessionDescription(**offer))
        await pc.setLocalDescription(await pc.createAnswer())
        emit(local_description(pc, host))
        async with asyncio.timeout(8):
            await connected.wait()
            await video.ready.wait()
        tasks += [asyncio.create_task(reader.read(1)), asyncio.create_task(disconnected.wait())]
        tasks.append(asyncio.create_task(model_sessions(channel, queue, video, pc, rotate, omni, native76, short_units)))
        done, _ = await asyncio.wait(tasks, timeout=680 if arena else 110, return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            try:
                task.result()
            except MediaStreamError:
                pass  # A sender that closed its video track is finished.
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await pc.close()


class Desktop(VideoStreamTrack):
    """Pace compressed access units. aiortc packetizes them without transcoding."""
    def __init__(self, surface, request, failed):
        super().__init__()
        self.surface = surface
        self.request = request
        self.failed = failed
        self.count = 0
        self.due = None
        self.masked_since = None
        self.terminal_until = None

    def terminal(self):
        # One local handoff to a separately pinned native plugin. Never
        # authorize a new video source or send this marker to the gateway.
        check(self.terminal_until is None and self.count and self.masked_since is None,
              "invalid terminal handoff")
        self.terminal_until = time.monotonic() + 20

    async def recv(self):
        try:
            now = time.monotonic()
            if self.due is None:
                self.due = now
            await asyncio.sleep(max(0, self.due-now))
            begin = time.monotonic()
            self.due = max(begin, self.due) + 1/HZ if begin-self.due > .08 else self.due+1/HZ
            self.surface.stdin.write(self.request)
            await self.surface.stdin.drain()
            async with asyncio.timeout(1.5):
                data = json.loads(await self.surface.stdout.readline())
                if data.get("error"):
                    raise ValueError("surface "+data["error"])
                size = data["bytes"]
                check(0 < size <= 2**21, "H264 size")
                raw = await self.surface.stdout.readexactly(size)
            check(raw.startswith(b"\x00\x00\x00\x01"), "invalid H264")
            # Same transition budget as Actions.waitFrame, independent of
            # frame cadence. Only neutral pixels ever pass while unverified.
            if data.get("mask"):
                self.masked_since = self.masked_since or begin
                check(begin-self.masked_since < 2.7 or
                      (self.terminal_until is not None and begin < self.terminal_until),
                      "window not verified")
            else:
                self.masked_since = None
            packet = av.Packet(raw)
            packet.pts = packet.dts = self.count*TICKS
            packet.time_base = Fraction(1, 90000)
            emit(dict(type="rtc.capture", id=self.count, app=data.get("app", "Mask"),
                      mask_reason=data.get("reason"), stamp=data.get("stamp"),
                      epoch=data.get("epoch", 0), serial=data.get("serial", 0), h264_bytes=size,
                      capture_ms=round(1000*(time.monotonic()-begin)),
                      **({"changed": data["changed"]} if "changed" in data else {})))
            if "vision" in data:
                emit(dict(type="rtc.vision", **data["vision"]))
            self.count += 1
            return packet
        except Exception as error:
            if not self.failed.done():
                self.failed.set_exception(error)
            raise


async def commands(reader, channel, desktop=None):
    while data := await reader.readline():
        obj = json.loads(data)
        if obj["type"] == "rtc.terminal":
            check(desktop is not None and len(obj) == 1, "unexpected handoff")
            desktop.terminal()
        elif obj["type"] == "input_audio_buffer.append":
            send(channel, base64.b64decode(obj["audio"], validate=True))
        else:
            send(channel, data.decode().strip())


async def close_child(child):
    if child is None:
        return
    child.stdin.close()
    try:
        await asyncio.wait_for(child.wait(), 2)
    except TimeoutError:
        if child.returncode is None:
            child.kill()
        await child.wait()


async def authorize_capture(reader):
    # A local, one-shot IPC marker. No remote track, frame request or
    # microphone packet may flow on a speculative connection.
    message = await asyncio.wait_for(reader.readline(), 6)
    check(message == b'{"type":"rtc.activate"}\n', "capture not authorized")


async def transmit(args):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.connect((args.host, 51277))
        ip = sock.getsockname()[0]
    lan(ip)
    pc = peer()
    failed = asyncio.get_running_loop().create_future()
    surface = remote = worker = None
    done = False
    try:
        reader = await standard_input()
        surface = await asyncio.create_subprocess_exec(
            args.binary, args.doc, args.image, "--rtc", stdin=-1, stdout=-1, limit=2**18)
        request = b"test\n" if args.test else b"table\n" if args.table else b"next\n"
        desktop = Desktop(surface, request, failed)
        transceiver = pc.addTransceiver(desktop, direction="sendonly")
        codecs = [c for c in RTCRtpSender.getCapabilities("video").codecs
                  if c.mimeType in ("video/H264", "video/rtx")]
        transceiver.setCodecPreferences(codecs)
        channel = pc.createDataChannel("realtime", ordered=True)

        @channel.on("message")
        def relay(data):
            nonlocal done
            try:
                entry = json.loads(data)
                if entry.get("type") == "session.closed":
                    done = True
                emit(entry)
            except Exception as error:
                if not failed.done():
                    failed.set_exception(error)

        @pc.on("connectionstatechange")
        def check_peer():
            if pc.connectionState == "failed" and not failed.done():
                failed.set_exception(ConnectionError("ICE failed"))

        await pc.setLocalDescription(await pc.createOffer())
        receiver = 'PYTHONPATH=lib python3 -Bu peer.py --receive --host ' + args.host
        if args.arena:
            receiver = ('PYTHONPATH=lib python3 -Bu peer-arena-v3.py --receive --arena '
                        + ('--omni ' if args.omni else '') + '--host ' + args.host)
        elif args.omni:
            # A missing experimental gateway must fail closed, never run the control.
            script = 'peer-omni-mac-v1.py' if args.overlap else 'peer-omni-v4.py'
            receiver = ('PYTHONPATH=lib python3 -Bu ' + script + ' --receive --omni '
                        + ('--short-units ' if args.short_units else '') + '--host ' + args.host)
        elif args.native76:
            receiver = 'PYTHONPATH=lib python3 -Bu peer-native76-v1.py --receive --native76 --host ' + args.host
        elif args.turns:
            receiver = ('if [ -f peer-turns-v1.py ]; then PYTHONPATH=lib python3 -Bu peer-turns-v1.py '
                        '--receive --turns --host ' + args.host + '; else ' + receiver + '; fi')
        remote = await asyncio.create_subprocess_exec(
            "/usr/bin/ssh", "-T", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes",
            "-oConnectTimeout=5", "-oClearAllForwardings=yes", args.host,
            # Preserve existing gateways only when the new directory is absent.
            "cd ~/.local/share && { if [ -d flagdive-rtc ]; then cd flagdive-rtc; "
            "else cd skycpm-rtc; fi; } && " + receiver,
            stdin=-1, stdout=-1)
        remote.stdin.write(line(local_description(pc, ip)))
        await remote.stdin.drain()
        answer = json.loads(await asyncio.wait_for(remote.stdout.readline(), 8))
        check("H264/90000" in answer["sdp"], "H264 unavailable")
        if args.defer_capture:
            emit(dict(type="rtc.waiting"))
            await authorize_capture(reader)
        await pc.setRemoteDescription(RTCSessionDescription(**answer))
        x11 = args.image == "--x11"
        emit(dict(type="rtc.negotiated", codec="H264", encoder="libx264" if x11 or args.arena else "VideoToolbox-hw",
                  hz=HZ, audio="pcm16-sctp", capture="Chromium" if args.arena else "test" if args.test else "X11" if x11 else "SCStream"))
        worker = asyncio.create_task(commands(reader, channel, desktop if args.image == "--pixels" else None))
        exit_task = asyncio.create_task(remote.wait())
        finished, _ = await asyncio.wait([worker, failed, exit_task],
                                         timeout=680 if args.arena else 110, return_when=asyncio.FIRST_COMPLETED)
        if failed in finished:
            failed.result()
        if worker in finished:
            worker.result()
        elif not done:
            raise ConnectionError("receiver stopped")
    finally:
        if worker is not None:
            worker.cancel()
        await pc.close()
        await asyncio.gather(close_child(surface), close_child(remote))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--receive", action="store_true")
    mode.add_argument("--send", action="store_true")
    parser.add_argument("--host", type=lan, required=True)
    parser.add_argument("--test", action="store_true")
    profiles = parser.add_mutually_exclusive_group()
    profiles.add_argument("--turns", action="store_true")
    profiles.add_argument("--omni", action="store_true")
    profiles.add_argument("--native76", action="store_true")
    parser.add_argument("--overlap", action="store_true")
    parser.add_argument("--arena", action="store_true")
    parser.add_argument("--short-units", action="store_true")
    parser.add_argument("--defer-capture", action="store_true")
    parser.add_argument("--table", action="store_true")
    parser.add_argument("binary", nargs="?")
    parser.add_argument("doc", nargs="?")
    parser.add_argument("image", nargs="?")
    opts = parser.parse_args()
    if opts.arena and any((opts.native76, opts.turns, opts.overlap, opts.short_units, opts.test, opts.table)):
        parser.error("incompatible arena profile")
    if opts.short_units and not opts.omni:
        parser.error("short units require --omni")
    try:
        asyncio.run(receive(opts.host, opts.turns, opts.omni, opts.native76, opts.short_units, opts.arena) if opts.receive else transmit(opts))
    except Exception as exc:
        if opts.send:
            emit(dict(type="rtc.failure", reason=str(exc)[:80] if type(exc) in (ValueError, ConnectionError)
                      else type(exc).__name__))
        reason = str(exc) if str(exc) in (
            "video stalled", "RTP ordering", "video dimensions", "data channel closed",
            "data channel backlog", "early backend close", "Arena frame over chunk budget"
        ) else type(exc).__name__
        print("receiver stopped:" if opts.receive else "sender stopped:", reason, file=sys.stderr)
        sys.exit(1)
