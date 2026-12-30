"""Exercise the optional worker protocol on a CPU without loading weights."""

import contextlib
import importlib.util
import json
from pathlib import Path
import socket
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
import uuid


class WorkerProtocol(unittest.TestCase):
    def setUp(self):
        source = Path(__file__).resolve().parents[1] / "scripts/decision-worker.py"
        spec = importlib.util.spec_from_file_location("worker", source)
        self.worker = importlib.util.module_from_spec(spec)
        fake = SimpleNamespace(inference_mode=contextlib.nullcontext)
        with patch.dict(sys.modules, {"torch": fake}):
            spec.loader.exec_module(self.worker)
        self.worker.args = SimpleNamespace(model="glide")
        self.worker.choose = Mock(return_value="review")
        self.packet = {
            "model": "glide",
            "id": str(uuid.uuid4()),
            "state": {"seen": ["sheet"]},
            "criteria": {"review": "Inspect", "focus": "Switch"},
        }

    def request(self, raw):
        client, server = socket.socketpair()
        with client, server, patch("builtins.print"):
            client.settimeout(1)
            client.sendall(raw)
            client.shutdown(socket.SHUT_WR)
            self.worker.Handle(server, None, None)
            server.shutdown(socket.SHUT_WR)
            return client.recv(2048)

    def test_one_reply_bound_to_request(self):
        line = json.dumps(self.packet).encode() + b"\n"
        reply = json.loads(self.request(line + line))
        self.assertEqual(reply["choice"], "review")
        self.assertEqual(reply["id"], self.packet["id"])
        self.assertEqual(reply["model"], self.packet["model"])
        self.assertGreaterEqual(reply["inference_ms"], 0)
        self.worker.choose.assert_called_once()

    def test_reject_bad_packet_before_inference(self):
        for override in (
            {"id": "wrong"},
            {"model": "bison"},
            {"state": "z" * 1025},
            {"criteria": {"only": "x"}},
            {"criteria": {"a": "x", "b": 1}},
        ):
            with self.subTest(override=list(override)):
                raw = json.dumps({**self.packet, **override}).encode()
                self.assertFalse(self.request(raw + b"\n"))
        valid = json.dumps(self.packet).encode()
        self.assertFalse(self.request(valid))
        self.assertFalse(self.request(valid + b" " * 4096 + b"\n"))
        self.worker.choose.assert_not_called()

    def test_unknown_choice_is_never_forwarded(self):
        self.worker.choose.return_value = "unexpected"
        self.assertFalse(self.request(json.dumps(self.packet).encode() + b"\n"))
