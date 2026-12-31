"""Offline tests. No microphone, desktop capture, ICE or model connection."""
import asyncio
import json
import subprocess
import time
import unittest
from pathlib import Path

import av
from FlagDive.rtc.peer import Latest, lan, upload, authorize_capture, Desktop, commands


class GatewayTest(unittest.IsolatedAsyncioTestCase):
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
