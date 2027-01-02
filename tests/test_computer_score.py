"""Offline AX scorer checks. No model, desktop, or saved document required."""
import json
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
import unittest

scorer = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/score-computer.py"))
score, summary = scorer["score"], scorer["summary"]
MODEL = "MiniCPM-o-5_5"


class ComputerScoreTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "run"
        inbox = self.path / "Inbox"
        inbox.mkdir(parents=True)
        self.name = "Sample-8712.txt"
        (inbox / self.name).touch()
        self.events = []
        self.add("input", model=MODEL, m4=False, duration_ms=170)
        self.add("tool_call", name="observe", id="a", args={"target": "inbox"})
        self.add("tool_result", id="a", result={"ok": False})
        self.add("tool_call", name="focus", id="b", args={"target": "inbox"})
        self.add("pi.dispatch", plugin="computer", name="focus", id="b")
        self.add("tool_result", id="b", result={"ok": True, "target": "inbox",
                "elements": [{"text": self.name}]})
        self.add("tool_call", name="type", id="c", args={"target": "draft", "text": self.name})
        self.add("pi.dispatch", plugin="computer", name="type", id="c")
        self.add("action", kind="type", state="verified")
        self.add("tool_result", id="c", result={"ok": True, "target": "draft",
                "front": True, "elements": [{"text": self.name}]})
        self.add("computer.done", completed=True, stats={"errors": 0})
        self.add("receipt", name="readback", target="draft", front=True)
        self.add("result", verified=True, model=MODEL, harness="pi", browser=False, source="AX")

    def add(self, event, **fields):
        self.events.append(dict(type=event, ms=1500 + 1200 * len(self.events), **fields))

    def run_score(self):
        (self.path / "events.jsonl").write_text("\n".join(map(json.dumps, self.events)))
        return score(self.path)

    def test_replace_requires_source_read_original_and_one_verified_change(self):
        self.events = self.events[:1]
        original, mark = "📂 单号 123\n标记：待填写", "Note-8572"
        after = original.replace("待填写", mark)
        (self.path / "Source.html").write_text(f"<p>{mark}</p>")
        (self.path / "Before.txt").write_text(original)
        for name, target, value in [("observe", "page", mark), ("focus", "draft", original),
                                    ("replace", "draft", after)]:
            self.add("tool_call", name=name, id=name,
                     args=dict(target=target, id="e", find="待填写", text=mark))
            self.add("pi.dispatch", plugin="computer", name=name, id=name)
            if name == "replace":
                self.add("action", kind=name, state="submitted")
                self.add("action", kind=name, state="verified")
            self.add("tool_result", id=name, result=dict(ok=True, target=target, front=True,
                     elements=[dict(text=value, id="e", replaceable=target == "draft")]))
        self.add("computer.done", completed=True, stats={"errors": 0})
        self.add("receipt", name="readback", target="draft", front=True)
        self.add("result", verified=True, model=MODEL, harness="pi", browser=True, replace=True, source="AX")
        self.assertEqual(self.run_score()["status"], "verified")
        self.add("action", kind="replace", state="submitted")
        self.assertEqual(self.run_score()["status"], "failed")
        self.events.pop()
        self.events[3]["result"]["elements"][0]["text"] = "Different"
        self.assertEqual(self.run_score()["status"], "failed")

    def test_recovered_and_timing(self):
        row = self.run_score()
        self.assertEqual(row["status"], "verified")
        self.assertEqual((row["calls"], row["failed_calls"], row["unanswered_calls"]), (3, 1, 0))
        self.assertTrue(row["recovered_after_error"])
        self.assertFalse(row["self_recovered"])
        self.assertTrue(row["ax_readback"])
        self.assertFalse(row["app_plugin_used"])
        self.assertEqual(row["input_to_first_call_ms"], 1200)
        self.assertEqual(row["speech_to_first_call_ms"], 200)
        self.assertEqual(row["end_to_first_call_ms"], 30)
        self.assertEqual(row["speech_to_first_receipt_ms"], 5000)
        self.assertEqual(row["m4_requests"], "unknown")

    def test_controller_counters_and_precedence(self):
        for ext, n in (("before", 107), ("after", 108)):
            (self.path.parent / f"run.{ext}").write_text(f"M4 {n} 3 0\n")
        self.assertEqual(self.run_score()["m4_requests"], 1)
        self.events[-1].update(group="local-m4", plannerRequests=2)
        row = self.run_score()
        self.assertEqual((row["group"], row["m4_requests"], row["bridge_delta"]), ("local-m4", 2, 1))
        del self.events[-1]["plannerRequests"]
        self.assertEqual(self.run_score()["m4_requests"], "unknown")

    def test_separate_approved_planners_and_never_count_deepseek_as_m4(self):
        for name in ("minimax-m4", "deepseek-v4.1-flash"):
            with self.subTest(name=name):
                self.events[-1].update(group="octopus-" + name, plannerRequests=1)
                self.events.insert(1, dict(type="planner.request", model=name, ms=1510))
                self.events.insert(2, dict(type="planner.result", outcome="timeout", ms=1670))
                row = self.run_score()
                self.assertEqual(row["m4_requests"], int(name == "minimax-m4"))
                self.assertEqual(row["planner_outcomes"], {"timeout": 1})
                self.assertEqual(row["planner_submissions"], 0)
                self.assertEqual(summary([row])["groups"][0]["delegated_trials"], 1)
                del self.events[1:3]
                self.assertEqual(self.run_score()["m4_requests"], "unknown")

    def test_no_claim_of_self_recovery_without_counter(self):
        self.events[-3].update(group="solo", plannerRequests=0)
        self.assertTrue(self.run_score()["self_recovered"])
        self.events[7]["id"] = "other"
        self.assertEqual(self.run_score()["status"], "failed")

    def test_reject_unverified_and_missing_sources(self):
        self.events[-2]["front"] = False
        self.assertEqual(self.run_score()["status"], "failed")
        self.events[-2]["front"] = True
        (self.path / "Source.html").write_text("<p>Other</p>")
        self.events[-1]["browser"] = True
        self.assertEqual(self.run_score()["status"], "failed")

    def test_timeout_and_broken_log_stay_in_denominator(self):
        passed = self.run_score()
        self.events = self.events[:2]
        self.add("computer.done", completed=False, stats={"errors": 0})
        timeout = self.run_score()
        self.assertEqual(timeout["status"], "timeout")
        self.assertEqual(timeout["unanswered_calls"], 1)
        total = summary([passed, timeout, score(self.path / "missing")])
        self.assertEqual(total["trials"], 3)
        self.assertEqual(total["groups"][0]["success_rate"], 0.5)
        self.assertEqual(total["statuses"]["incomplete"], 1)

    def test_delayed_disk_observation_is_not_an_action_or_a_receipt(self):
        draft = self.path / "Draft.txt"
        self.assertEqual(self.run_score()["disk_match_at_scoring"], "unknown")
        draft.write_text(self.name)
        self.assertTrue(self.run_score()["disk_match_at_scoring"])
        draft.write_text(self.name + "!")
        row = self.run_score()
        self.assertFalse(row["disk_match_at_scoring"])
        self.assertEqual(row["status"], "verified")

    def test_scripted_runs_are_separate(self):
        model = self.run_score()
        self.events = [e for e in self.events if e["type"] in {"pi.dispatch", "action", "receipt", "result"}]
        self.events[-1].update(model=None, text=self.name)
        scripted = self.run_score()
        self.assertEqual(scripted["status"], "verified")
        self.assertEqual(scripted["mode"], "scripted")
        self.assertEqual(len(summary([model, scripted])["groups"]), 2)

    def test_recorded_stop_reason_wins_over_legacy_inference(self):
        self.events = self.events[:2]
        self.add("computer.finish", reason="deadline")
        self.add("computer.done", completed=False, stats={"errors": 0})
        for why in ("no_progress", "deadline", "call_limit"):
            self.events[-2]["reason"] = why
            row = self.run_score()
            self.assertEqual(row["reason"], why)
            self.assertEqual(row["status"], "timeout" if why == "deadline" else why)

    def test_recovery_after_read_only_failure_does_not_count_as_a_first_pass(self):
        events = self.events
        self.events = []
        self.add("attempt.start", task_id="t", revision=0)
        self.events.append(events[0])
        self.add("failure", message="invalid_function_call")
        self.add("computer.done", reason="invalid_function_call", completed=False, stats={"errors": 1})
        self.add("recovery", task_id="t", revision=1)
        self.add("attempt.start", task_id="t", revision=1)
        self.events.extend(events[1:])
        row = self.run_score()
        self.assertEqual(row["status"], "verified")
        self.assertFalse(row["first_pass"])
        self.assertTrue(row["retry_pass"])
        self.assertEqual(row["first_stop"], "invalid_function_call")
        self.events.insert(2, dict(type="action", state="submitted", kind="type", ms=1))
        self.assertNotEqual(self.run_score()["status"], "verified")

    def test_a_dispatch_from_a_retired_revision_invalidates_even_a_correct_write(self):
        self.events[:0] = [{"type": "attempt.start", "task_id": "t", "revision": 2, "ms": 0},
                          {"type": "scheduler", "task_id": "t", "revision": 1, "state": "dispatch", "ms": 0}]
        row = self.run_score()
        self.assertEqual(row["stale_dispatches"], 1)
        self.assertNotEqual(row["status"], "verified")
