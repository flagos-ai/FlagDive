"""Receipt timing does not imply that the receipt caused a decision."""
from pathlib import Path
import runpy
import unittest

scorer = runpy.run_path(str(Path(__file__).resolve().parents[1] / "bench/score_rtc.py"))
score = scorer["continuation_metrics"]


class ReceiptTests(unittest.TestCase):
    def test_age_limits_still_exclude_stale_media(self):
        check = scorer["stale_slots"]
        self.assertEqual(check([dict(rx_age_ms=379, age_ms=650)]), 0)
        self.assertEqual(check([dict(rx_age_ms=380, age_ms=100),
                                dict(rx_age_ms=10, age_ms=651)]), 2)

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

    def test_terminal_proposals_remain_visible_and_cannot_earn_receipts(self):
        audit = scorer["terminal_metrics"]
        call = dict(event="wire", kind="response.function_call_arguments.done", call_id="a")
        events = [call, dict(event="tool_call", id="a"), dict(event="save_verified", ms=10),
                  dict(event="tool_result", id="a", result=dict(status="saved", ok=True)),
                  dict(event="document.sealed", write="a"), dict(call, call_id="b"),
                  dict(event="tool.retired", write="a", id="b")]
        self.assertIsNone(audit(events)["save_receipt_ms"])
        events.append(dict(event="tool.applied", id="a", ms=33))
        self.assertEqual(audit(events), dict(proposed=2, admitted=1, retired=1,
                                             post_save_proposals=1, sealed=True, save_receipt_ms=23))
        for bad in [events[:-2], events + [dict(event="tool.applied", id="b", ms=34)],
                    events[:4] + events[5:], events + [dict(event="tool_call", id="c")]]:
            with self.assertRaises(AssertionError):
                audit(bad)
