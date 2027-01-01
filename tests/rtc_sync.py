"""Local H.264 + ordered PCM calibration. No model, fixture, speaker or microphone."""
import asyncio
import base64
import io
import json
import math
import struct
import time
from unittest.mock import patch

import av
from aiortc import RTCConfiguration, RTCPeerConnection, RTCRtpSender, VideoStreamTrack
from PIL import Image

from benchmarks.host import encoder
from FlagDive.rtc.peer import HZ, Latest, commands, upload


def lit(slot):
    return slot >= 0 and 4 <= slot % 10 < 7


class Flash(VideoStreamTrack):
    def __init__(self):
        super().__init__()
        self.enc = encoder()
        self.number, self.zero = 0, None
        self.start = None

    async def recv(self):
        self.start = self.start or time.monotonic()
        await asyncio.sleep(max(0, self.start + self.number / 10 - time.monotonic()))
        on = self.zero is not None and lit(self.number-self.zero)
        im = Image.new("RGB", (1280, 800), "white" if on else "black")
        frame = av.VideoFrame.from_image(im).reformat(format="yuv420p")
        frame.pts = self.number
        packet, = self.enc.encode(frame)
        packet.time_base = self.enc.time_base
        packet.pts = packet.dts = self.number
        self.number += 1
        return packet


async def check(patched, delay):
    left, right = [RTCPeerConnection(RTCConfiguration(iceServers=[])) for _ in range(2)]
    source, video = Flash(), Latest(arena=True, standard=not patched)
    tx = left.addTransceiver(source, direction="sendonly")
    tx.setCodecPreferences([c for c in RTCRtpSender.getCapabilities("video").codecs
                            if c.mimeType in ("video/H264", "video/rtx")])
    dc = left.createDataChannel("realtime", ordered=True)
    reader, inbox = asyncio.StreamReader(), asyncio.Queue()
    opened, drained = asyncio.Event(), asyncio.Event()
    dc.on("open", opened.set)
    tasks, pcm, seen, slots, emitted = [], [], [], [], []

    @dc.on("message")
    def telemetry(data):
        msg = json.loads(data)
        if msg["type"] == "rtc.slot":
            slots.append(msg)

    class Sink:
        async def send(self, line):
            msg = json.loads(line)
            if msg["type"] == "input_audio_buffer.append":
                seq = len(seen)
                if patched:
                    assert msg["sglang"] == {"seq": seq, "t_start_ms": seq*20}
                seen.append(base64.b64decode(msg["audio"], validate=True))
            elif msg["type"] == "sglang.input_image.append":
                assert msg["sglang"]["t_ms"] == len(emitted)*100
                image = Image.open(io.BytesIO(base64.b64decode(msg["image"])))
                assert image.size == video.model_size
                emitted.append(image.convert("L").getpixel((100, 100)) > 127)
            elif msg["type"] == "sglang.input_audio.end":
                drained.set()

    @right.on("track")
    def accept(track):
        tasks.append(asyncio.create_task(video.consume(track)))

    @right.on("datachannel")
    def channel(remote):
        remote.on("message", inbox.put_nowait)
        tasks.append(asyncio.create_task(upload(Sink(), remote, inbox, video, omni=patched)))

    def send(kind, **data):
        reader.feed_data(json.dumps(dict(type=kind, **data)).encode()+b"\n")

    try:
        await left.setLocalDescription(await left.createOffer())
        await right.setRemoteDescription(left.localDescription)
        await right.setLocalDescription(await right.createAnswer())
        await left.setRemoteDescription(right.localDescription)
        await asyncio.gather(opened.wait(), video.ready.wait())
        tasks.append(asyncio.create_task(commands(reader, dc)))
        send("session.update", session={"sglang": {"stack_frames": 10}})
        source.zero = source.number + 2
        # Calibration only. Never alter the live actor's input clock.
        start = source.start + source.zero / HZ + delay
        for i in range(300):
            await asyncio.sleep(max(0, start + i*.020 - time.monotonic()))
            if i % 5 == 0:
                send("rtc.sample", index=i//5, t_ms=i*20)
            # Different amplitude per packet detects reordering within each pulse.
            gain = 9000+i if lit(i//5) else 0
            chunk = struct.pack("<320h", *(round(gain*math.sin(n*math.pi/8)) for n in range(320)))
            pcm.append(chunk)
            send("input_audio_buffer.append", audio=base64.b64encode(chunk).decode())
        send("sglang.input_audio.end")
        await drained.wait()
        while len(slots) < 60:
            await asyncio.sleep(.01)
        assert seen == pcm and len(emitted) == len(slots) == 60
        for n, info in enumerate(slots):
            assert (info["index"], info["t_ms"]) == (n, 100*n)
            assert emitted[n] == lit(info["capture_id"]-source.zero)

        def starts(values):
            return [i for i, on in enumerate(values) if on and (i == 0 or not values[i-1])]
        heard, shown = starts([any(buf) for buf in seen]), starts(emitted)
        assert len(heard) == len(shown) == 6
        return dict(patched=patched, delay_ms=round(delay*1000), pcm=len(seen), images=len(emitted),
                    held=sum(s["held"] for s in slots),
                    image_minus_audio_ms=[100*f-20*p for f,p in zip(shown, heard)])
    finally:
        reader.feed_eof()
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await asyncio.gather(left.close(), right.close())
        for task in tasks:
            if not task.cancelled() and task.exception():
                raise task.exception()


async def main():
    # Advertise loopback candidates exclusively, with no STUN or TURN.
    with patch("aioice.ice.get_host_addresses", return_value=["127.0.0.1"]):
        for patched in (False, True):
            delays = (0, .02, 1/HZ+.02)
            for delay in (reversed(delays) if patched else delays):
                print(json.dumps(await asyncio.wait_for(check(patched, delay), timeout=15)), flush=True)


if __name__ == "__main__":
    asyncio.run(main())
