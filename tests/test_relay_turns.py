"""Exercise the ordered relay with in-memory sockets, video slots and SCTP."""
import asyncio
import json
import unittest
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from FlagDive.rtc import peer


class Backend:
    def __init__(self, index, log):
        self.index, self.log = index, log
        self.sent = []
        self.inbox = asyncio.Queue()
        self.inbox.put_nowait(json.dumps({"type": "session.created", "id": index}))

    async def send(self, line):
        self.sent.append(json.loads(line)["type"])

    def __aiter__(self):
        self.reader = asyncio.current_task()
        return self

    async def __anext__(self):
        try:
            line = await self.inbox.get()
        except asyncio.CancelledError:
            # Detect a new connection started before cancellation has settled.
            await asyncio.sleep(0)
            self.log.append(("cancel", self.index))
            raise
        if line is None:
            raise StopAsyncIteration
        return line


class RelayTest(unittest.IsolatedAsyncioTestCase):
    @asynccontextmanager
    async def relay(self, rotate=True, *, native76=False, omni=False):
        self.log, self.sockets, self.active = [], [], 0
        self.input, self.output = asyncio.Queue(), asyncio.Queue()
        self.video = SimpleNamespace(at_slot=AsyncMock(return_value={"type": "sglang.input_image.append"}))
        pc = SimpleNamespace(getStats=AsyncMock(return_value={}))
        channel = SimpleNamespace(readyState="open", bufferedAmount=0, send=self.receive)

        @asynccontextmanager
        async def connect(url, **kwargs):
            expected = 51276 if native76 else 51278 if omni else 51277
            self.assertEqual(url, peer.BACKEND.replace(":51277/", f":{expected}/"))
            self.assertEqual(self.active, 0)
            self.active += 1
            ws = Backend(len(self.sockets), self.log)
            self.sockets.append(ws)
            self.log.append(("open", ws.index))
            try:
                yield ws
            finally:
                self.assertTrue(ws.reader.done())
                await asyncio.sleep(0)
                self.active -= 1
                self.log.append(("close", ws.index))

        with patch.object(peer, "connect", connect):
            task = asyncio.create_task(peer.model_sessions(channel, self.input, self.video, pc, rotate, omni, native76))
            try:
                yield task
            finally:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
                self.assertEqual(self.active, 0)
                self.assertTrue(self.input.empty())

    def receive(self, line):
        event = json.loads(line)
        if event["type"] == "rtc.turn":
            self.log.append(("marker", event["turn"]))
        self.output.put_nowait(event)

    async def expect(self, kind, **data):
        event = await asyncio.wait_for(self.output.get(), 1)
        self.assertEqual(event, {"type": kind, **data})

    def post(self, kind, **data):
        self.input.put_nowait(json.dumps({"type": kind, **data}))

    async def test_profile_uses_only_the_selected_loopback_service(self):
        for profile in ("native76", "omni"):
            async with self.relay(False, **{profile: True}):
                await self.expect("session.created", id=0)
                self.assertEqual(len(self.sockets), 1)

    async def test_only_one_live_model_and_fresh_audio_clock_after_rotation(self):
        async with self.relay() as task:
            for turn in (0, 1):
                await self.expect("rtc.turn", turn=turn)
                await self.expect("session.created", id=turn)
                self.post("session.update", session={"sglang": {"stack_frames": 10}})
                self.post("rtc.sample", index=0, t_ms=0)
                self.input.put_nowait(bytes(640))
                if turn == 0:
                    self.post("rtc.rotate", turn=1)
            self.sockets[0].inbox.put_nowait(json.dumps({"type": "response.output_audio.delta"}))
            self.sockets[1].inbox.put_nowait(json.dumps({"type": "session.updated"}))
            await self.expect("session.updated")
        self.assertTrue(task.cancelled())
        self.assertEqual(self.log, [(event, turn) for turn in (0, 1)
                                    for event in ("open", "marker", "cancel", "close")])
        for ws in self.sockets:
            self.assertEqual(ws.sent, ["session.update", "sglang.input_image.append", "input_audio_buffer.append"])
        self.assertEqual(self.video.at_slot.await_count, 2)

    async def test_invalid_rotation_fails_before_a_second_connection(self):
        for rotate, turn in ((False, 1), (True, 0), (True, 2), (True, "1"),
                             (True, None), (True, True), (True, 1.0)):
            with self.subTest(rotate=rotate, turn=turn):
                async with self.relay(rotate) as task:
                    if rotate:
                        await self.expect("rtc.turn", turn=0)
                    await self.expect("session.created", id=0)
                    self.post("rtc.rotate", turn=turn)
                    with self.assertRaisesRegex(ValueError, "invalid turn boundary"):
                        await asyncio.wait_for(task, 1)
                self.assertEqual(len(self.sockets), 1)
                self.assertEqual(self.sockets[0].sent, [])
                self.assertEqual(self.log[-2:], [("cancel", 0), ("close", 0)])

    async def test_rotation_limit(self):
        async with self.relay() as task:
            for turn in range(6):
                await self.expect("rtc.turn", turn=turn)
                await self.expect("session.created", id=turn)
                self.post("rtc.rotate", turn=turn+1)
            with self.assertRaisesRegex(ValueError, "invalid turn boundary"):
                await asyncio.wait_for(task, 1)
        self.assertEqual(len(self.sockets), 6)

    async def test_legacy_session_waits_for_signalling_eof_after_close(self):
        async with self.relay(False) as task:
            await self.expect("session.created", id=0)
            self.post("session.close")
            self.sockets[0].inbox.put_nowait(json.dumps({"type": "session.closed"}))
            await self.expect("session.closed")
            self.assertFalse(task.done())
        self.assertEqual(self.log, [("open", 0), ("close", 0)])
        self.assertTrue(task.cancelled())
        self.assertEqual(self.sockets[0].sent, ["session.close"])

    async def test_backend_failure_also_cancels_the_waiting_upload(self):
        async with self.relay() as task:
            await self.expect("rtc.turn", turn=0)
            await self.expect("session.created", id=0)
            self.sockets[0].inbox.put_nowait(None)
            with self.assertRaisesRegex(ConnectionError, "early backend close"):
                await asyncio.wait_for(task, 1)
        self.post("session.close")
        await asyncio.sleep(0)
        self.assertEqual(self.input.qsize(), 1)
        self.assertEqual(self.log[-1], ("close", 0))
