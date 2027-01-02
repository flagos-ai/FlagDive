import unittest

from benchmarks.arena_trace import followups


def _start():
    return [{"type": "wire", "session_id": "s1"},
            {"type": "ready", "receipts": True},
            {"type": "trial", "hz": 10, "unit_ms": 1000}]


def _submit(key, ms=1000):
    return [{"type": "tool_call", "id": key, "ms": ms},
            {"type": "input.posted", "id": key, "through": 2}]


def _ack(key, ms=1100):
    return [{"type": "tool_result", "id": key, "result": {"posted": True}},
            {"type": "tool.received", "id": key},
            {"type": "tool.applied", "id": key, "unit_id": "unit_0", "ms": ms}]


class FollowupsTests(unittest.TestCase):
    def test_published_followups_match_every_cohort_including_unscored_rows(self):
        import csv
        from pathlib import Path
        from benchmarks.arena import TASKS
        root = Path(__file__).parents[1] / "benchmarks"
        with (root / "arena-continuation.csv").open() as stream:
            rows = list(csv.DictReader(stream))
        indexed = {row["run"]: row for row in rows}
        self.assertEqual(len(rows), len(indexed))
        for label in ("01", "02", "03", "04b", "05"):
            with (root / f"arena-uniform-{label}.csv").open() as stream:
                assignments = list(csv.DictReader(stream))
            self.assertCountEqual([r["task"] for r in assignments], TASKS.keys())
            for assignment in assignments:
                row = indexed.pop(assignment["run"])
                for key in row.keys() & assignment.keys():
                    self.assertEqual(row[key], assignment[key])
                self.assertEqual(int(row["post_ack"]), int(row["same_unit"]) + int(row["later_unit"]))
                self.assertLessEqual(int(row["later_with_capture"]), int(row["later_unit"]))
                for prefix in ("", "denied_"):
                    same, later, silent, short = (int(row[prefix + key]) for key in
                        ("next_call_same", "next_call_later", "no_call_three", "cut_short"))
                    self.assertEqual(same + later + silent + short, int(row[prefix + "ack_units"]))
                    self.assertLessEqual(int(row[prefix + "next_call_posted"]), same + later)
        self.assertFalse(indexed)

    def test_single_post_without_a_later_call_needs_three_complete_following_units(self):
        start = _start() + _submit("a") + _ack("a")
        units = [{"type":"unit.done"}]*4
        for events, quiet in ((units, 1), (units[:-1], 0),
                              (units + _submit("b", 5200), 1),
                              (units[:1] + [{"type":"rtc.backpressure"}] + units[1:], 0)):
            r = followups(start + events)
            self.assertEqual((r["ack_units"], r["no_call_three"], r["cut_short"]), (1, quiet, 1-quiet))
            self.assertEqual(r["next_call_posted"], 0)

    def test_refusals_are_separate_and_mixed_units_do_not_double_count(self):
        decline = _submit("b")[:1] + _ack("b")
        decline[1]["result"]["posted"] = False
        boundary = [{"type":"unit.done"}]
        r = followups(_start() + decline + boundary + _submit("c", 2100))
        self.assertEqual((r["ack_units"], r["denied_ack_units"], r["denied_next_call_later"],
                          r["denied_next_call_posted"]), (0, 1, 1, 1))
        mixed = followups(_start() + _submit("a") + decline + _ack("a") + boundary*4)
        self.assertEqual((mixed["ack_units"], mixed["denied_ack_units"], mixed["no_call_three"]), (1, 0, 1))
        cancelled = followups(_start() + decline + [{"type":"revoked"}] + boundary*4)
        self.assertEqual((cancelled["denied_no_call_three"], cancelled["denied_cut_short"]), (0, 1))
        with self.assertRaisesRegex(ValueError, "Duplicate consumption"):
            followups(_start() + decline + [decline[-1]])

    def test_last_positive_receipt_anchors_a_unit_and_excludes_late_queue_execution(self):
        start = _start() + _submit("a") + _submit("b") + _ack("a")
        follow = _submit("already", 1110)
        events = start + follow[:1] + _ack("b", 1120) + follow[1:]
        events += [{"type":"unit.done"}, {"type":"tool_call","id":"refused","ms":2000}]
        r = followups(events)
        self.assertEqual((r["ack_units"], r["next_call_same"], r["next_call_later"]), (1, 0, 1))
        self.assertEqual(r["next_call_posted"], 0)
        self.assertEqual(followups(events + _submit("new", 2100))["next_call_posted"], 1)
        after_gap = events + [{"type":"revoked"}] + _submit("new", 2100)
        self.assertEqual(followups(after_gap)["next_call_posted"], 0)

    def test_local_event_order_and_decoder_units_are_independent(self):
        start = _start() + _submit("a") + _ack("a")
        boundary = [{"type": "unit.done"}]
        same = followups(start + _submit("b", 1500) + boundary)
        self.assertEqual((same["same_unit"], same["later_unit"], same["later_p50_ms"]), (1, 0, None))
        later = followups(start + boundary + _submit("b", 1100))
        self.assertEqual((later["same_unit"], later["later_unit"], later["later_with_capture"]), (0, 1, 0))
        self.assertEqual((later["later_p50_ms"], later["later_p95_ms"]), (0, 0))
        interrupted = followups(start + boundary + [{"type":"rtc.gap"}] + _submit("b", 1500))
        self.assertEqual((interrupted["interrupted_pair"], interrupted["later_unit"]), (1, 0))

    def test_late_frame_telemetry_cannot_backfill_a_followup(self):
        start = _start() + _submit("a") + _ack("a") + [{"type":"unit.done"}]
        capture = {"type":"capture", "id":"f"}
        frame = {"type":"frame", "capture_id":"f", "index":10, "held":False, "app":"page"}
        accepted = [{"type":"image.accepted", "index":k} for k in range(11)]
        proposal = _submit("b", 2130)
        valid = followups(start + [capture, frame] + accepted + proposal)
        self.assertEqual((valid["later_unit"], valid["later_with_capture"], valid["later_p50_ms"]), (1, 1, 1030))
        for segment in ([capture] + accepted + proposal + [frame],
                        [capture, frame] + accepted[:-1] + proposal + accepted[-1:],
                        [capture, dict(frame, held=True)] + accepted + proposal):
            row = followups(start + segment)
            self.assertEqual((row["later_unit"], row["later_with_capture"], row["capture_after_ack"]), (1, 0, 0))

    def test_temporal_order_explicit_ack(self):
        result = followups(_start() + _submit("a") + _ack("a") + _submit("b", 1200))
        self.assertEqual((result["adjacent"], result["post_ack"],
                          result["unconfirmed_pair"], result["ack_to_call_p50_ms"]),
                         (1, 1, 0, 100))

    def test_ordering_requires_received_before_applied(self):
        chain = _ack("a")
        events = _start() + _submit("a") + [chain[0], chain[2], chain[1]]
        result = followups(events + _submit("b", 1200))
        self.assertEqual((result["post_ack"], result["unconfirmed_pair"]), (0, 1))

    def test_queued_call_posted_later_is_pre_ack(self):
        events = _start() + _submit("a") + [{"type": "tool_call", "id": "b", "ms": 1100}]
        events += _ack("a") + [{"type": "input.posted", "id": "b", "through": 2}]
        result = followups(events)
        self.assertEqual((result["pre_ack"], result["post_ack"]), (1, 0))

    def test_cancellation_between_ack_and_proposal_interrupts(self):
        events = _start() + _submit("a") + _ack("a")
        events.append({"type": "wire", "session_id": "s1",
                       "kind": "response.done", "status": "cancelled"})
        events += _submit("b", 1200)
        result = followups(events)
        self.assertEqual((result["interrupted_pair"], result["post_ack"]), (1, 0))

    def test_visible_change_before_ack_without_new_capture(self):
        events = _start() + [
            {"type": "capture", "id": "c0", "epoch": 0, "stamp": "old", "serial": 1},
            {"type": "tool_call", "id": "a", "ms": 1000},
            {"type": "input.posted", "id": "a", "through": 2},
            {"type": "capture", "id": "c1", "epoch": 0, "stamp": "new", "serial": 3},
            {"type": "frame", "capture_id": "c1", "index": 0,
             "held": False, "app": "page"},
            {"type": "input.review", "id": "a", "changed": True, "from": "c0", "to": "c1"},
            {"type": "image.accepted", "index": 0}]
        events += _ack("a") + _submit("b", 1200)
        result = followups(events)
        self.assertEqual((result["prior_change_in_view"], result["capture_after_ack"],
                          result["post_ack"]), (1, 0, 1))
        events[-1]["through"] = 3
        events += [
            {"type": "capture", "id": "c2", "epoch": 0, "stamp": "next", "serial": 4},
            {"type": "frame", "capture_id": "c2", "index": 1, "held": False, "app": "page"},
            {"type": "input.review", "id": "b", "changed": True, "from": "c1", "to": "c2"}]
        self.assertEqual(followups(events)["two_changes"], 1)
        for evidence in ({"epoch": 1}, {"serial": 3}, {"stamp": "new"}):
            with self.subTest(evidence):
                altered = [dict(e, **evidence) if e.get("id") == "c2" else e for e in events]
                self.assertEqual(followups(altered)["two_changes"], 0)

    def test_fresh_accepted_nonheld_image_after_ack(self):
        events = _start() + _submit("a") + _ack("a") + [
            {"type": "capture", "id": "c1", "epoch": 0, "stamp": "new", "serial": 3},
            {"type": "frame", "capture_id": "c1", "index": 0,
             "held": False, "app": "page"},
            {"type": "image.accepted", "index": 0}]
        events += _submit("b", 1200)
        result = followups(events)
        self.assertEqual((result["capture_after_ack"], result["post_ack"]), (1, 1))
        for invalid in ({"retired": True}, {"held": True}, {"app": "Mask"}, {"index": 10}):
            with self.subTest(invalid):
                altered = [dict(e, **invalid) if e["type"] == "frame" else e for e in events]
                self.assertEqual(followups(altered)["capture_after_ack"], 0)

    def test_replay_cannot_join_different_sessions_or_missing_receipts(self):
        start = _start() + _submit("a") + _ack("a")
        with self.assertRaisesRegex(ValueError, "Mixed model sessions"):
            followups(start + [{"type": "wire", "session_id": "other"}] + _submit("b", 1200))
        start[1]["receipts"] = False
        self.assertEqual(followups(start + _submit("b", 1200))["unconfirmed_pair"], 1)

    def test_late_ack_after_both_posts_and_gap_before_ack(self):
        events = _start() + _submit("a")
        queued = events + _submit("b", 1050) + _ack("a")
        self.assertEqual(followups(queued)["pre_ack"], 1)
        interrupted = events + [{"type": "rtc.gap"}] + _ack("a") + _submit("b", 1200)
        self.assertEqual(followups(interrupted)["interrupted_pair"], 1)
