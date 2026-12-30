"""Read synthetic trial logs and macOS timing/counter sidecars only."""
import json
import runpy
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace


score = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/score-keynote.py"))["score"]
OPTIONS = SimpleNamespace(expected_pages=6, require_reopen=True)


class ScoreTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "trial.1"
        self.path.mkdir()
        self.write(".before", "M4 107 3 0\n")

    def write(self, suffix, value):
        (self.path.parent / (self.path.name + suffix)).write_text(value)

    def row(self, events=(), **result):
        (self.path / "result.json").write_text(json.dumps(dict(ok=False, **result)))
        (self.path / "events.jsonl").write_text("".join(json.dumps(e) + "\n" for e in events))
        return score(self.path, OPTIONS)

    def test_m4_snapshots_and_timing(self):
        self.write(".after", "M4 108 4 2\n")
        self.write(".time", "warning\n   63.38 real   6.18 user  2.19 sys\n"
                   "  68190208  maximum resident set size\n 34115280  peak memory footprint\n")
        row = self.row()
        self.assertEqual(row["m4_before"], [107, 3, 0])
        self.assertEqual(row["m4_after"], [108, 4, 2])
        self.assertEqual(row["m4_requests_delta"], 1)
        self.assertEqual(row["process"], dict(wall_s=63.38, user_s=6.18, sys_s=2.19, max_rss_bytes=68190208))
        self.write(".after", "M4 107 3 0\n")
        self.assertEqual(self.row()["m4_requests_delta"], 0)

    def test_unmeasured_is_not_zero(self):
        row = self.row(m4=False)
        self.assertIsNone(row["process"])
        self.assertIsNone(row["m4_after"])
        self.assertIsNone(row["m4_requests_delta"])
        for data in ("M4 107", "M4 20 0 0", "M4 107 3 0\nM4 109 4 0"):
            with self.subTest(data=data):
                self.write(".after", data)
                self.assertIsNone(self.row()["m4_requests_delta"])

    def test_server_rejection_does_not_imply_a_callback_or_client_retry(self):
        error = "invalid_function_call Invalid model function call"
        row = self.row([dict(type="failure", message=error)], error=error)
        self.assertEqual(row["server_invalid_function_calls"], 1)
        self.assertEqual((row["tool_calls"], row["invalid"], row["retries"]), (0, 0, 0))
        self.assertEqual(self.row(error=error)["server_invalid_function_calls"], 1)

    def test_client_parameter_failure_is_separate(self):
        row = self.row([dict(type="tool_call", id="x"),
                        dict(type="tool_result", id="x", result=dict(ok=False))], invalid=1)
        self.assertEqual(row["server_invalid_function_calls"], 0)
        self.assertEqual((row["tool_calls"], row["invalid"], row["failed_tool_results"]), (1, 1, 1))
