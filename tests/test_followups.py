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
