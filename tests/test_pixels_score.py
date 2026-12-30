"""The post-session judge and media trace must agree. No model required."""
import json
from pathlib import Path
import runpy
import tempfile
import unittest

module = runpy.run_path(str(Path(__file__).parents[1]/"scripts/score-pixels.py"))


class PixelScoreTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)/"C1"
        source = self.root/"Inputs-new"
        source.mkdir(parents=True)
        (source/"Sample-1947.txt").write_text("领取码：472031")
        (self.root/"Draft-new.txt").write_text("")
        self.events = []

        def add(kind, **data):
            self.events.append(dict(type=kind, ms=len(self.events)*100, **data))

        add("trial", group="C", task="excerpt", wav_sha256="same")
        add("rtc.negotiated", capture="SCStream", hz=10, codec="H264")
        add("input", group="C", duration_ms=1, transcript=False, m4=False, model="MiniCPM-o-5_5")
        for i, (kind, action) in enumerate([("finder", "double_click"), ("source", "key"), ("draft", "type")]):
            add("capture", id=i, app=kind, stamp=str(i))
            add("frame", capture_id=i, app=kind, held=False, rx_ms=100*i, age_ms=80)
            add("tool_call", name=action, id=str(i))
            add("pi.dispatch", id=str(i), name=action, plugin="computer")
            add("input.submit", id=str(i), scope=kind, frame_id=i)
            add("input.sent", id=str(i))
            add("tool_result", id=str(i), result=dict(ok=True))
            add("tool.applied", id=str(i))
        add("computer.done", group="C", stats=dict(frames=3, accepted=3, errors=0),
            done=True, stop="finished", plannerRequests=0)
        add("judge", group="C", verified=True, blocked=False, actual="472031", task="excerpt")

    def score(self):
        (self.root/"events.jsonl").write_text("\n".join(map(json.dumps,self.events)))
        return module["score"](self.root)

    def test_correct_window_and_judge_do_not_prove_disk_persistence(self):
        result = self.score()
        self.assertTrue(result["verified"])
        self.assertTrue(result["opened"])
        self.assertFalse(result["disk_match"])
        self.assertIsNone(result["bridge_delta"])
        self.events[-1]["actual"]="000000"
        self.assertFalse(self.score()["verified"])

    def test_neutral_video_wrong_group_and_hidden_assistance_are_ineligible(self):
        for index, key, value in [(1,"capture","test"), (2,"transcript",True), (-1,"group","B"),
                                  (-2,"plannerRequests",1), (3,"stamp",None)]:
            old = self.events[index][key]
            self.events[index][key] = value
            self.assertFalse(self.score()["verified"])
            self.events[index][key] = old
        self.events.append(dict(type="ax.observe"))
        self.assertFalse(self.score()["verified"])

    def test_incomplete_trials_remain_in_denominator(self):
        a = self.score()
        self.events.pop()
        b = self.score()
        self.assertFalse(b["verified"])
        (summary,) = module["summarize"]([a,b])
        self.assertEqual((summary["verified"],summary["n"]), (1,2))

    def test_stale_action_and_contaminated_reply_cannot_pass(self):
        event = next(e for e in self.events if e["type"]=="input.submit")
        event["ms"] += 501
        self.assertEqual(self.score()["stale"], 1)
        self.assertFalse(self.score()["verified"])
        event["ms"] -= 501
        next(e for e in self.events if e["type"]=="tool_result")["result"]["elements"] = []
        self.assertFalse(self.score()["verified"])

    def test_one_missing_ack_and_different_build_are_reported(self):
        a = self.score()
        self.assertTrue(a["call_after_first_ack"])
        self.events.remove(next(e for e in self.events if e["type"]=="tool.applied"))
        (self.root.parent/"C1.source").write_text("abc  helper\n")
        b = self.score()
        self.assertEqual(b["unconfirmed"], 1)
        self.assertFalse(b["verified"])
        self.assertEqual(len(module["summarize"]([a,b])), 2)

    def test_order_breaks_same_millisecond_ties(self):
        for e in self.events:
            e["ms"] = 25
        result = self.score()
        self.assertTrue(result["call_after_first_ack"])
        self.assertEqual(result["ack_to_call_ms"], 0)
        self.assertTrue(result["verified"])
        i = next(i for i,e in enumerate(self.events) if e["type"]=="tool.applied")
        self.events[i-1], self.events[i] = self.events[i], self.events[i-1]
        self.assertFalse(self.score()["verified"])
        self.events.insert(i+1, self.events[i].copy())
        self.assertFalse(self.score()["verified"])

    def test_refused_followup_does_not_count_as_another_post(self):
        self.assertTrue(self.score()["sent_after_input"])
        self.events[:] = [e for e in self.events if e["type"]!="input.sent" or e.get("id")=="0"]
        after = self.score()
        self.assertTrue(after["call_after_input"])
        self.assertFalse(after["sent_after_input"])
        self.events[:] = [e for e in self.events if e["type"]!="input.sent"]
        none = self.score()
        self.assertTrue(none["call_after_first_ack"])
        self.assertFalse(none["first_input_ack"])
        self.assertFalse(none["call_after_input"])

    def test_correct_write_without_finish_is_separate_from_session_and_disk(self):
        done=self.events[-2]
        done.update(done=False,stop="stalled")
        a=self.score()
        self.assertTrue(a["verified"])
        self.assertLess(a["first_type_ms"],a["to_judge_ms"])
        (self.root/"Draft-new.txt").write_text("472031")
        b=self.score()
        done.update(done=True,stop="finished")
        c=self.score()
        result,=module["summarize"]([a,b,c])
        self.assertEqual(result["verified_without_finish"],2)
        self.assertEqual(result["verified_on_disk"],2)

    def test_wire_ids_are_checked_but_not_exported(self):
        def wire(kind, **fields):
            return dict(type="wire",kind=kind,ms=1,session_id="private-id",**fields)
        trace=[wire("session.created")]
        for e in self.events:
            if e["type"]=="tool_call":
                trace.append(wire("response.function_call_arguments.done",call_id=e["id"]))
            if e["type"]=="tool.applied":
                trace.append(wire("conversation.item.done",call_id=e["id"]))
            trace.append(e)
        trace.insert(-2,wire("session.closed"))
        self.events=trace
        row=self.score()
        self.assertTrue(row["verified"] and row["wire_aligned"])
        self.assertNotIn("private-id",json.dumps(row))
        trace[-3]["session_id"]="another"
        self.assertFalse(self.score()["verified"])
        trace[-3]["session_id"]="private-id"
        trace.insert(-3,wire("response.function_call_arguments.done",call_id="missing"))
        self.assertFalse(self.score()["verified"])
        trace[-4]=wire("error",error_code="invalid_function_call")
        self.assertEqual(self.score()["server_errors"],["invalid_function_call"])
        self.assertFalse(self.score()["verified"])
