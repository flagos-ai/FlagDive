"""Synthetic two-clip logs and tiny on-disk ZIPs. No Keynote or network."""
import hashlib
import json
import runpy
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

score = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/score-live.py"))["score"]
MODEL = "MiniCPM-o-5_5"


class LiveScoreTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "trial.1"
        self.path.mkdir()
        for suffix in (".before", ".after"):
            self.path.with_name(self.path.name + suffix).write_text("M4 10 0 0\n")
        self.events = []
        self.gen = 0
        self.add("input", model=MODEL, harness="pi", m4=False)
        self.add("speech.start", clip=0)
        self.add("preview.visible")
        self.add("speech.end", clip=0)
        self.call("a", "1|Old|Body;2|Next|Later", ["insert", "insert"], False)
        self.add("edit.request", kind="insert", index=0)
        self.reply("insert", ["1", "Old", "Body", "", ""])
        self.add("edit.readback", kind="insert", ok=True, index=0, count=1)
        self.add("speech.start", clip=1)
        self.gen = 1
        self.add("interrupt", old=0, reason="speech", blocked_ms=10, onset_ms=self.events[-1]["unix_ms"])
        self.add("audio.flushed", playing=True)
        self.add("pi.outcome", generation=0, id="a", isError=True)
        self.add("retired", generation=0, id="a")
        self.reply("observe", ["Old", "Body"])
        self.add("reconcile", match=True, pages=1)

    def add(self, event, **attrs):
        self.events.append({"type": event, "unix_ms": 100 + 10 * len(self.events),
                            "generation": self.gen, **attrs})

    def reply(self, verb, result):
        self.add("keynote.reply", verb=verb, result=result)

    def call(self, ref, action, kinds, export):
        self.add("tool_call", id=ref, name="edit_keynote", args={"action": action})
        self.add("pi.dispatch", id=ref, plugin="keynote", name="edit_keynote")
        self.add("pi.before", id=ref, permitted=True)
        self.add("intent", id=ref, kinds=kinds, exportFile=export)

    def get(self, event):
        return next(e for e in self.events if e["type"] == event)

    def run_score(self, **kwargs):
        (self.path / "events.jsonl").write_text("\n".join(map(json.dumps, self.events)))
        return score(self.path, **kwargs)

    def deck(self, *fields):
        with ZipFile(self.path / "Deck.key", "w") as archive:
            archive.writestr("Index/Document.iwa", "doc")
            archive.writestr("Index/Slide-7.iwa", "slide")
        pptx = self.path / "Deck.pptx"
        with ZipFile(pptx, "w") as archive:
            archive.writestr("ppt/presentation.xml", '<root xmlns:r="r"><sldIdLst><sldId r:id="x"/></sldIdLst></root>')
            archive.writestr("ppt/_rels/presentation.xml.rels",
                             '<rels><Relationship Id="x" Type="r/slide" Target="slides/slide1.xml"/></rels>')
            texts = "".join(f"<sp><txBody><p><r><t>{text}</t></r></p></txBody></sp>" for text in fields)
            archive.writestr("ppt/slides/slide1.xml", f"<sld><cSld><spTree>{texts}<pic/></spTree></cSld></sld>")
        return hashlib.sha256(pptx.read_bytes()).hexdigest()

    def revise(self, key="title"):
        pair = ["New", "Body"] if key == "title" else ["Old", "New"]
        self.add("ready", model=MODEL)
        self.add("speech.end", clip=1)
        self.call("b", ("标题" if key == "title" else "正文") + "|New;导出", ["replace"], True)
        self.add("edit.request", kind="replace", field=key, index=0)
        self.reply("replace", ["1", *pair])
        self.add("edit.readback", kind="replace", field=key, index=0, ok=True, count=1)
        self.add("save.request")
        self.reply("save", pair)
        self.add("save.readback", pages=1)
        self.add("export.request")
        self.add("export.verified", ok=True, pages=1, sha256=self.deck(*pair))
        self.add("pi.outcome", id="b", isError=False)
        self.add("tool_result", id="b", result=dict(ok=True, exported=True, pages=1))
        self.add("tool.applied", id="b")
        self.add("turn.done", gen=1, receipt="b", interrupted=False)
        self.reply("reopen", pair.copy())
        self.add("reopen.readback", ok=True, pages=1)
        self.add("result", ok=True, state="verified", pages=1, exported=True, reopened=True, m4=False, model=MODEL)

    def stop(self):
        self.add("voice_stop")
        self.gen = 2
        self.reply("observe", ["Old", "Body"])
        self.add("stop.readback", unchanged=True, pages=1, exported=False)
        self.add("result", ok=False, state="cancelled", reason="voice_stop", exported=False, pages=1, m4=False, model=MODEL)

    def test_revision_timing_and_target(self):
        self.revise()
        row = self.run_score(expect_title="New")
        self.assertEqual(row["status"], "revision_verified", row)
        self.assertEqual(row["failed_calls"], 0)
        self.assertEqual((row["preview_visible_ms"], row["speech_end_ms"], row["content_request_ms"]), (10, 20, 70))
        self.assertEqual((row["block_ms"], row["onset_to_flush_ms"], row["reconnect_ms"]), (10, 20, 60))
        self.assertEqual(self.run_score(expect_title="Wrong")["status"], "failed")

    def test_single_page_with_content_layout(self):
        self.get("tool_call").update(name="add_slide", args={"title": "Old", "body": "Body",
                                                            "layout": "Title and Content"})
        self.get("pi.dispatch").update(name="add_slide")
        self.get("intent").update(kinds=["insert"])
        self.revise()
        for e in self.events:
            if e.get("id") == "b" and e["type"] in ("tool_call", "pi.dispatch"):
                e["name"] = "replace_text"
                if e["type"] == "tool_call":
                    e["args"] = {"field": "title", "text": "New", "export": True}
        row = self.run_score(expect_title="New")
        self.assertEqual(row["status"], "revision_verified")
        self.assertEqual(row["pending_inserts"], 0)
        self.get("tool_call")["args"]["body"] = "Wrong"
        self.assertFalse(self.run_score()["checks"]["original"])

    def test_body_only(self):
        self.revise("body")
        self.assertEqual(self.run_score(expect_body="New")["status"], "revision_verified")
        self.assertEqual(self.run_score(expect_title="New")["status"], "failed")
        next(e for e in self.events if e.get("verb") == "replace")["result"][1] = "Edited twice"
        self.assertEqual(self.run_score()["status"], "failed")

    def test_explicit_cover_verifies_six_boxes_and_the_original_model_fields(self):
        self.get("input")["cover"] = True
        self.get("tool_call").update(name="add_slide", args=dict(
            title="Old", body="A ｜ B | C | D | E", layout="Title Slide"))
        self.get("pi.dispatch").update(name="add_slide")
        self.get("intent").update(kinds=["insert"])
        self.revise()
        body = "A|B|C|D|E"
        for e in self.events:
            if e.get("id") == "b" and e["type"] in ("tool_call", "pi.dispatch"):
                e["name"] = "replace_text"
                if e["type"] == "tool_call":
                    e["args"] = dict(field="title", text="New", export=True)
            if e["type"] == "keynote.reply":
                e["result"] = [body if t == "Body" else t for t in e["result"]]
        self.get("export.verified")["sha256"] = self.deck("New", *body.split("|"))
        row = self.run_score(expect_title="New")
        self.assertEqual(row["status"], "revision_verified", row)
        self.assertEqual(row["files"]["pptx"]["editable_texts"], 6)
        legacy = self.get("tool_call")["args"]
        fields = dict(title="Old", eyebrow="A", subtitle="B", focus1="C", focus2="D", focus3="E")
        self.get("tool_call")["args"] = fields
        self.assertEqual(self.run_score(expect_title="New")["status"], "revision_verified")
        for bad in (dict(fields, focus1="D", focus2="C"), dict(fields, focus1="C|D"),
                    dict(fields, body=body), dict(fields, focus3=""), dict(fields, focus2=4),
                    {k: v for k, v in fields.items() if k != "eyebrow"}):
            self.get("tool_call")["args"] = bad
            self.assertFalse(self.run_score()["checks"]["original"])
        self.get("tool_call")["args"] = legacy
        self.get("input")["cover"] = False
        self.assertFalse(self.run_score()["checks"]["disk"])
        self.get("input")["cover"] = True
        self.get("export.verified")["sha256"] = self.deck("New", body)
        self.assertFalse(self.run_score()["checks"]["disk"])
        for bad in ("A|B|C|D", "A|B|C|D| ", "A|B|C|D|F"):
            self.get("tool_call")["args"]["body"] = bad
            self.assertFalse(self.run_score()["checks"]["original"])

    def test_must_have_pi_receipts_and_reopen(self):
        self.revise()
        for event in ("tool.applied", "pi.dispatch", "reopen.readback", "reconcile"):
            with self.subTest(event=event):
                item = self.get(event)
                item["type"] = "ignored"
                self.assertEqual(self.run_score()["status"], "failed")
                item["type"] = event
        next(e for e in self.events if e.get("verb") == "reopen")["result"][1] = "Modified"
        self.assertEqual(self.run_score()["status"], "failed")

    def test_disk_corruption_or_wrong_text_even_with_matching_hash(self):
        self.revise()
        self.get("export.verified")["sha256"] = self.deck("New", "Unexpected")
        self.assertFalse(self.run_score()["files"]["pptx_ok"])
        self.get("export.verified")["sha256"] = self.deck("New", "Body")
        (self.path / "Deck.key").write_bytes(b"truncated")
        self.assertEqual(self.run_score()["status"], "failed")

    def test_effective_stop_without_active_playback(self):
        self.get("audio.flushed")["playing"] = False
        self.stop()
        row = self.run_score()
        self.assertEqual(row["status"], "stop_verified", row)
        self.assertEqual(row["pending_inserts"], 1)
        self.assertIsNone(row["onset_to_flush_ms"])
        self.assertIsNone(row["second_end_ms"])
        self.assertIsNone(row["reconnect_ms"])
        self.events[-3]["result"][0] = "Changed"
        self.assertEqual(self.run_score()["status"], "failed")

    def test_old_writes_after_stop(self):
        self.stop()
        self.add("action", generation=0, state="submitted")
        self.add("edit.request", generation=0, kind="insert")
        row = self.run_score()
        self.assertEqual((row["status"], row["old_actions"], row["old_writes"]), ("failed", 1, 1))

    def test_native_reply_in_flight_is_not_an_old_write(self):
        self.stop()
        reply = next(e for e in self.events if e.get("verb") == "insert")
        self.events.remove(reply)
        self.events.remove(self.get("edit.readback"))
        reply.update(generation=1, unix_ms=self.get("interrupt")["unix_ms"] + 1)
        self.events.insert(self.events.index(self.get("interrupt")) + 1, reply)
        row = self.run_score()
        self.assertEqual((row["status"], row["old_writes"], row["late_insert_replies"]), ("stop_verified", 0, 1))

    def test_unrelated_stale_dispatch_invalidates_an_otherwise_correct_revision(self):
        self.revise()
        self.add("pi.dispatch", id="old", generation=0, name="edit_keynote", plugin="keynote")
        self.assertFalse(self.run_score()["checks"]["no_stale_writes"])

    def test_denied_correction_can_be_retried(self):
        self.call("bad", "正文|Unexpected", ["replace"], False)
        self.add("pi.outcome", id="bad", isError=True)
        self.add("edit.failure", id="bad")
        self.add("tool_result", id="bad", result={"ok": False})
        self.revise()
        row = self.run_score(expect_title="New")
        self.assertEqual((row["status"], row["failed_calls"]), ("revision_verified", 1))

    def test_unrequested_append(self):
        self.revise()
        self.add("edit.request", kind="insert")
        self.assertEqual(self.run_score()["status"], "failed")

    def test_unmeasured_m4_never_reports_zero(self):
        self.stop()
        self.path.with_name(self.path.name + ".after").write_text("unknown")
        row = self.run_score()
        self.assertIsNone(row["m4_requests"])
        self.assertEqual(row["status"], "failed")

    def test_no_interrupt_and_duplicate_invalid_reports(self):
        self.events = self.events[:4]
        self.add("failure", message="invalid_function_call")
        self.add("result", ok=False, state="failed", reason="invalid_function_call")
        self.add("audio.flushed", playing=False)
        row = self.run_score()
        self.assertEqual(row["status"], "not_triggered")
        self.assertEqual(row["invalid_function_calls"], 1)
        self.assertIsNone(row["content_request_ms"])
        self.assertIsNone(row["block_ms"])


if __name__ == "__main__":
    unittest.main()
