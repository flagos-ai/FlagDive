"""Receipt timing does not imply that the receipt caused a decision."""
from pathlib import Path
import runpy
import unittest

score = runpy.run_path(str(Path(__file__).resolve().parents[1] / "bench/score_rtc.py"))["continuation_metrics"]


class ReceiptTests(unittest.TestCase):
    def setUp(self):
        self.burst = [
            dict(event="tool_call", id="a", ms=0),
            dict(event="tool_call", id="b", ms=10),
            dict(event="tool.applied", id="b", ms=35, unit_id="unit_3"),
            dict(event="tool.applied", id="a", ms=50, unit_id="unit_4"),
        ]
        self.marker = dict(event="flow.continue", units=5, after=5)

    def test_last_receipt_to_next_proposal_excludes_post_save(self):
        events = self.burst + [
            dict(event="tool_call", id="c", ms=62),
            dict(event="save_verified", ms=120),
            dict(event="tool.applied", id="c", ms=130, unit_id="unit_5"),
            dict(event="tool_call", id="d", ms=180),
        ]
        self.assertEqual(score(events)["receipt_to_proposal_ms"], [12])

    def test_no_marker_during_receipt_burst_or_open_unit(self):
        closed = dict(event="unit.done", index=4)
        for events in [self.burst[:-1]+[closed], self.burst]:
            with self.assertRaises(AssertionError):
                score(events+[self.marker])
        self.assertEqual(score(self.burst+[closed, self.marker])["checked_markers"], 1)
