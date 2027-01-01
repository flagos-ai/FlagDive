"""Offline tests. No microphone, desktop capture, ICE or model connection."""
import asyncio
import json
import io
import subprocess
import time
import unittest
from pathlib import Path

import av
from FlagDive.rtc.peer import Latest, lan, upload, authorize_capture, Desktop, commands


class GatewayTest(unittest.IsolatedAsyncioTestCase):
    def test_arena_budget_is_per_slot_and_preserves_dimensions(self):
        from PIL import Image
        from FlagDive.rtc.peer import jpeg
        self.assertEqual(Latest().size, (980, 752))
        self.assertEqual(Latest(arena=True).size, (1280, 800))
        self.assertEqual(Latest(arena=True).model_size, (1280, 800))
        self.assertEqual(Latest(arena=True, standard=True).model_size, (1024, 640))
        self.assertEqual(Latest(standard=True).model_size, (980, 752))
        image = Image.effect_noise((1280, 800), 20).convert("RGB")
        packet = jpeg(av.VideoFrame.from_image(image), arena=True)
        self.assertLessEqual(len(packet)*10 + 32000, 1048576)
        self.assertEqual(Image.open(io.BytesIO(packet)).size, image.size)

    async def test_capture_stays_locked_until_local_activation(self):
        for invalid in (b"", b"{}\n", b'{"type":"rtc.sample"}\n', b'{"type":"rtc.activate","x":1}\n'):
            reader = asyncio.StreamReader()
            reader.feed_data(invalid)
            reader.feed_eof()
            with self.assertRaisesRegex(ValueError, "capture not authorized"):
                await authorize_capture(reader)
        reader = asyncio.StreamReader()
        reader.feed_data(b'{"type":"rtc.activate"}\nnext\n')
        await authorize_capture(reader)
        self.assertEqual(await reader.readline(), b"next\n")

    async def test_terminal_handoff_is_local_once_and_needs_an_unmasked_frame(self):
        desktop = Desktop(None, None, None)
        with self.assertRaises(ValueError):
            desktop.terminal()
        desktop.count = 1
        desktop.masked_since = time.monotonic()
        with self.assertRaises(ValueError):
            desktop.terminal()
        desktop.masked_since = None
        async def mark(target):
            reader = asyncio.StreamReader()
            reader.feed_data(b'{"type":"rtc.terminal"}\n')
            reader.feed_eof()
            await commands(reader, None, target)
        with self.assertRaises(ValueError):
            await mark(None)
        await mark(desktop)
        self.assertLessEqual(desktop.terminal_until, time.monotonic()+20)
        with self.assertRaises(ValueError):
            await mark(desktop)

    async def test_only_arena_accepts_one_pre_media_user_brief(self):
        class Sink:
            def __init__(self):
                self.sent = []

            async def send(self, data):
                self.sent.append(data)

        brief = {"type": "conversation.item.create", "item": {"type": "message", "role": "user",
                 "content": [{"type": "input_text", "text": "objective"}]}}
        for arena, role, expected in [(False, "user", 1), (True, "system", 1), (True, "user", 2)]:
            sink = Sink()
            q = asyncio.Queue()
            q.put_nowait(json.dumps({"type":"session.update","session":{"sglang":{"stack_frames":10}}}))
            brief["item"]["role"] = role
            for _ in range(2):
                q.put_nowait(json.dumps(brief))
            with self.assertRaisesRegex(ValueError, "unsupported brief"):
                await upload(sink, None, q, Latest(arena))
            self.assertEqual(len(sink.sent), expected)

    def test_lan(self):
        self.assertEqual(lan("10.0.0.2"), "10.0.0.2")
        for arg in ("-v", "example.org", "127.0.0.1", "8.8.8.8", "172.32.0.1"):
            with self.assertRaises(ValueError):
                lan(arg)

    async def test_late_video_fails_closed(self):
        window = Latest()
        window.id = 0
        window.last = time.monotonic()-1
        with self.assertRaisesRegex(ValueError, "stalled"):
            await window.at_slot(None, 2, 200)

    async def test_arena_gap_requires_new_pixels_before_resuming(self):
        from unittest.mock import patch
        stream=Latest(arena=True)
        stream.first=stream.last=time.monotonic()-0.5
        stream.id=1
        messages=[]

        async def arrive():
            from PIL import Image
            await asyncio.sleep(0.02)
            stream.last=time.monotonic()
            # A newly allocated PyAV frame can contain uninitialised noise.
            # This test isolates gap recovery from the independent size test.
            stream.frame=av.VideoFrame.from_image(Image.new("RGB", (1280,800), "navy"))
            stream.id=2
            stream.ready.set()

        with patch("FlagDive.rtc.peer.send",side_effect=lambda c,d:messages.append(d)):
            await asyncio.gather(arrive(),stream.at_slot(None,3,300))
        self.assertEqual([d["type"] for d in messages],["rtc.gap","rtc.slot"])
        self.assertEqual(messages[0]["last"],1)
        self.assertEqual(messages[1]["capture_id"],2)
        self.assertLess(messages[1]["rx_age_ms"],380)

    async def test_native_packet_clock_and_event_ids(self):
        class Video:
            async def at_slot(self, channel, frame, media_ms):
                return dict(type="sglang.input_image.append", event_id=f"frame-{frame}")

        class Sink:
            async def send(self, payload):
                sent.append(json.loads(payload))

        for omni in (True, False):
            sent = []
            q = asyncio.Queue()
            q.put_nowait(json.dumps(dict(type="session.update", event_id="cfg-1",
                                         session=dict(sglang=dict(stack_frames=10)))))
            for n in range(2):
                q.put_nowait(json.dumps(dict(type="rtc.sample", index=n, t_ms=n*100)))
                for i in range(5):
                    q.put_nowait(bytes(640))
            q.put_nowait(json.dumps(dict(type="conversation.item.create",
                                         item=dict(type="function_call_output"))))
            q.put_nowait(json.dumps(dict(type="session.close")))
            q.put_nowait(json.dumps(dict(type="invalid")))
            with self.assertRaisesRegex(ValueError, "unsupported event"):
                await upload(Sink(), None, q, Video(), omni=omni)
            self.assertEqual(sent[0]["event_id"], "cfg-1")
            self.assertEqual(sent[1]["event_id"], "frame-0")
            if omni:
                self.assertEqual(len(set(x["event_id"] for x in sent)), len(sent))
                self.assertEqual([x["sglang"] for x in sent if "audio" in x],
                                 [dict(seq=i, t_start_ms=i*20) for i in range(10)])
            else:
                self.assertFalse(any("sglang" in x for x in sent))

    async def test_short_units_do_not_reduce_video_clock(self):
        class Video:
            async def at_slot(self, channel, frame, media_ms):
                return dict(type="sglang.input_image.append", slot=media_ms)

        class Sink:
            async def send(self, payload):
                sent.append(json.loads(payload))

        for ms, stack in [(500, 5), (200, 2), (100, 1), (500, 10), (100, 5)]:
            q, sent = asyncio.Queue(), []
            cfg = dict(stack_frames=stack, timebase=dict(native_unit_ms=ms))
            q.put_nowait(json.dumps(dict(type="session.update", session=dict(sglang=cfg))))
            for frame in range(10):
                q.put_nowait(json.dumps(dict(type="rtc.sample", index=frame, t_ms=frame*100)))
                for _ in range(5):
                    q.put_nowait(bytes(640))
            q.put_nowait(json.dumps(dict(type="invalid")))
            valid = stack == ms//100
            with self.assertRaisesRegex(ValueError, "unsupported event" if valid else "short unit stack"):
                await upload(Sink(), None, q, Video(), omni=True, short_units=True)
            self.assertEqual([x["slot"] for x in sent if "slot" in x],
                             list(range(0, 1000, 100)) if valid else [])

    async def test_mac_progress_never_accepts_free_text_or_repeats(self):
        class Sink:
            async def send(self, payload):
                sent.append(json.loads(payload))
        for kind in ("rtc.stage", "rtc.resume"):
            for name, extra, count in [("save_table", {}, 1), ("save_text", {}, 1),
                                       ("click", {}, 0), ("save_text", {"text": "injection"}, 0)]:
                sent, q = [], asyncio.Queue()
                q.put_nowait(json.dumps({"type": "session.update", "session": {
                    "tools": [{"name": name}], "sglang": {"stack_frames": 10}}}))
                for _ in range(2):
                    q.put_nowait(json.dumps({"type": kind, **extra}))
                with self.assertRaisesRegex(ValueError, "invalid reminder"):
                    await upload(Sink(), None, q, None, omni=True)
                self.assertEqual(len(sent), 1 + count)

    async def test_decision_reminder_is_single_use_and_cannot_carry_content(self):
        class Sink:
            async def send(self, payload):
                sent.append(json.loads(payload))
        for omni, marker, count in [
            (True, {"type": "rtc.remind"}, 1),
            (True, {"type": "rtc.retry"}, 1),
            (False, {"type": "rtc.retry"}, 0),
            (True, {"type": "rtc.retry", "text": "arbitrary"}, 0),
            (True, {"type": "rtc.focus"}, 1),
            (False, {"type": "rtc.focus"}, 0),
            (True, {"type": "rtc.focus", "text": "arbitrary"}, 0),
            (True, {"type": "rtc.speech_end"}, 1),
            (False, {"type": "rtc.speech_end"}, 0),
            (True, {"type": "rtc.speech_end", "text": "arbitrary"}, 0),
            (False, {"type": "rtc.remind"}, 0),
            (True, {"type": "rtc.remind", "text": "arbitrary"}, 0),
        ]:
            sent, q = [], asyncio.Queue()
            q.put_nowait(json.dumps({"type": "session.update", "session": {"sglang": {"stack_frames": 10}}}))
            for _ in range(2):
                q.put_nowait(json.dumps(marker))
            with self.assertRaisesRegex(ValueError, "invalid reminder"):
                await upload(Sink(), None, q, None, omni=omni)
            self.assertEqual(len(sent), 1 + count)
            if count:
                self.assertEqual(sent[-1]["type"], "conversation.item.create")
                self.assertEqual(sent[-1]["item"]["role"], "system")
                self.assertEqual(sent[-1]["item"]["type"], "message")

    async def test_focus_marker_after_ordinary_reminder_has_its_own_single_slot(self):
        sent, q = [], asyncio.Queue()

        class Sink:
            async def send(self, payload):
                sent.append(json.loads(payload))

        q.put_nowait(json.dumps({"type": "session.update", "session": {"sglang": {"stack_frames": 10}}}))
        for marker in ("rtc.remind", "rtc.focus", "rtc.focus"):
            q.put_nowait(json.dumps({"type": marker}))
        with self.assertRaisesRegex(ValueError, "invalid reminder"):
            await upload(Sink(), None, q, None, omni=True)
        self.assertEqual(len(sent), 3)
        self.assertNotEqual(sent[1]["item"], sent[2]["item"])

    async def test_skip_slot(self):
        class Sink:
            async def send(self, payload):
                self.msg = json.loads(payload)
        q = asyncio.Queue()
        q.put_nowait(json.dumps({"type": "session.update", "session": {"sglang": {"stack_frames": 10}}}))
        q.put_nowait(bytes(640))
        with self.assertRaisesRegex(ValueError, "PCM timing"):
            await upload(Sink(), None, q, None)

    async def test_invalid_clock(self):
        q = asyncio.Queue()
        q.put_nowait(json.dumps({"type": "rtc.sample", "index": 0, "t_ms": 100}))
        with self.assertRaisesRegex(ValueError, "slot timing"):
            await upload(None, None, q, None)


class HardwareTest(unittest.TestCase):
    def test_neutral_plane(self):
        binary = Path(__file__).resolve().parents[1]/".build/SurfaceRTC"
        if not binary.is_file():
            self.skipTest("build on Apple silicon with scripts/build-media.sh")
        import io
        raw = subprocess.run([binary, "-", "-", "--rtc"], input=b"test\n"*15, check=True,
                             capture_output=True, timeout=15).stdout
        decoder = av.CodecContext.create("h264", "r")
        source = io.BytesIO(raw)
        for _ in range(15):
            h = json.loads(source.readline())
            self.assertEqual(h["app"], "Test")
            frame, = decoder.decode(av.Packet(source.read(h["bytes"])))
            self.assertEqual((frame.width, frame.height), (980, 752))
        self.assertFalse(source.read())
