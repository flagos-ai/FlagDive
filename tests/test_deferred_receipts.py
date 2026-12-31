"""A delayed rejection must never become input, a new call or a first-pass retry."""

from collections import defaultdict
from pathlib import Path
import runpy
import unittest

module = runpy.run_path(str(Path(__file__).parents[1] / "scripts/score-pixels.py"))


class ReceiptProof(unittest.TestCase):
    def setUp(self):
        self.trace = [
            dict(type="tool_call", id="early"),
            dict(type="input.rejected", id="early", reason="Speaking"),
            dict(type="scoped.defer", id="early"),
            dict(type="speech.end"),
            dict(type="scoped.resume", id="early"),
            dict(type="tool_result", id="early", result={"posted": False, "ok": False}),
            dict(type="tool.applied", id="early"),
            dict(type="tool_call", id="fresh"),
            dict(type="pi.dispatch", id="fresh"),
            dict(type="input.submit", id="fresh"),
        ]

    def valid(self, events):
        types = defaultdict(list)
        for i, e in enumerate(events):
            types[e["type"]].append(dict(e, _order=i))
        return module["deferred_order"](types)

    def test_unrelated_records_and_correct_order(self):
        self.assertTrue(self.valid([]))
        self.assertTrue(self.valid(self.trace[5:]))
        self.assertTrue(self.valid(self.trace))
        self.assertTrue(self.valid(self.trace[:7]))

    def test_malformed_and_reordered(self):
        for i in range(7):
            with self.subTest(removed=i):
                self.assertFalse(self.valid(self.trace[:i] + self.trace[i+1:]))
            with self.subTest(duplicate=i):
                self.assertFalse(self.valid(self.trace[:i+1] + self.trace[i:]))
        for i in range(6):
            flipped = self.trace[:]
            flipped[i:i+2] = reversed(flipped[i:i+2])
            self.assertFalse(self.valid(flipped))
        for changes in (dict(id="another"), dict(result={"posted": 0, "ok": False}),
                        dict(result={"posted": True, "ok": False}), dict(result={"ok": False})):
            changed = self.trace[:]
            changed[5] = dict(changed[5], **changes)
            self.assertFalse(self.valid(changed))

    def test_no_reuse_or_dispatch(self):
        for t in ("pi.dispatch", "input.submit", "input.sent", "scoped.focus.submit"):
            self.assertFalse(self.valid(self.trace + [dict(type=t, id="early")]))
        self.trace[1]["reason"] = "Other"
        self.assertFalse(self.valid(self.trace))

    def test_summarize_final_exact_separately_from_historical_check(self):
        row = dict(group="B+", task="excerpt", status="verified", verified=True,
                   completed=False, replayed=False, final_file_verified=True)
        result, = module["summarize"]([row, dict(row, replayed=True),
                                      dict(row, verified=False, final_file_verified=False)])
        self.assertEqual(result["first_pass"], 0)
        self.assertEqual(result["first_pass_final_file"], 1)
        self.assertEqual(result["recovered_final_file"], 1)
