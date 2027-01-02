"""Offline, synthetic interruption traces and tiny Keynote / OOXML ZIPs."""
import hashlib
import json
import runpy
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

score = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/score-resume.py"))["score"]
MODEL = "MiniCPM-o-5_5"
TARGETS = {1: "One", 3: "Three"}


class ResumeScoreTests(unittest.TestCase):
    def event(self, event, **kwargs):
        row = dict(type=event, generation=self.gen, unix_ms=100 + len(self.log) * 10)
        row.update(kwargs)
        self.log.append(row)
        return row

    def reply(self, verb, values):
        self.event("keynote.reply", verb=verb, result=list(values))

    def call(self, name, args, kinds):
        ref = dict(id=str(self.gen))
        self.event("tool_call", **ref, name=name, args=args)
        self.event("pi.dispatch", **ref, plugin="keynote", name=name)
        self.event("pi.before", **ref, permitted=True)
        self.event("intent", **ref, kinds=kinds, exportFile=self.gen == 2)

    def edit(self, kind, page):
        data = dict(kind=kind, index=page-1)
        self.event("action", **data, state="submitted", window_id=123)
        if kind == "replace":
            data["field"] = "title"
        self.event("edit.request", **data)
        self.reply(kind, [str(page), *self.text[-2:]])
        self.event("edit.readback", **data, ok=True, count=page)

    def files(self, text):
        with ZipFile(self.path / "Deck.key", "w") as key:
            key.writestr("Index/Document.iwa", "doc")
            for i in range(6):
                key.writestr(f"Index/Slide-{i}.iwa", "slide")
        file = self.path / "Deck.pptx"
        with ZipFile(file, "w") as pptx:
            ids = "".join(f'<sldId r:id="r{i}"/>' for i in range(6))
            rels = "".join(f'<Relationship Id="r{i}" Type="r/slide" Target="slides/slide{i}.xml"/>' for i in range(6))
            pptx.writestr("ppt/presentation.xml", f'<root xmlns:r="r"><sldIdLst>{ids}</sldIdLst></root>')
            pptx.writestr("ppt/_rels/presentation.xml.rels", f"<rels>{rels}</rels>")
            for i in range(6):
                boxes = "".join(f"<sp><txBody><p><r><t>{s}</t></r></p></txBody></sp>" for s in text[2*i:2*i+2])
                pptx.writestr(f"ppt/slides/slide{i}.xml", f"<sld><cSld><spTree>{boxes}</spTree></cSld></sld>")
        return hashlib.sha256(file.read_bytes()).hexdigest()

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "run"
        self.path.mkdir()
        for suffix in ("before", "after"):
            (self.path.parent / f"run.{suffix}").write_text("M4 109 3 0\n")
        self.gen, self.log, self.text = 0, [], []
        self.event("input", model=MODEL, harness="pi", m4=False, planPages=6)
        self.reply("prepare", ["doc", "blank"])
        self.event("window", window_id=123, app="com.apple.Keynote")
        self.event("speech.start", clip=0)
        self.event("speech.end", clip=0)
        self.event("ready", model=MODEL)
        self.call("edit_keynote", {"action": ";".join(f"2|T{i}|B{i}" for i in range(1, 7))}, ["insert"] * 6)
        self.event("plan.accepted", count=6, pages=[dict(layout="聚焦", title=f"T{i}", body=f"B{i}") for i in range(1, 7)])
        for page in range(1, 7):
            self.text.extend([f"T{page}", f"B{page}"])
            self.edit("insert", page)
            if page not in TARGETS:
                continue
            onset = self.event("speech.start", clip=self.gen+1)["unix_ms"]
            self.gen += 1
            self.event("interrupt", old=self.gen-1, reason="speech", onset_ms=onset, blocked_ms=10)
            self.event("audio.flushed", playing=self.gen == 1)
            self.event("retired", id=str(self.gen-1), generation=self.gen-1)
            self.reply("observe", self.text)
            self.event("reconcile", window_id=123, match=True, pages=page)
            self.event("ready", model=MODEL)
            self.event("speech.end", clip=self.gen)
            self.call("replace_text", {"text": TARGETS[page], "resume": True, "export": self.gen == 2}, ["replace"])
            self.text[-2] = TARGETS[page]
            self.edit("replace", page)
            self.reply("observe", self.text)
            self.event("plan.resume", count=6, remaining=6-page, exportFile=self.gen == 2, **{"from": page})
        for verb in ("save", "export"):
            self.event("action", state="submitted", kind=verb, index=6, window_id=123)
            self.event(verb+".request", pages=6)
            self.reply(verb, self.text if verb == "save" else ["exported"])
            if verb == "save":
                self.event("save.readback", pages=6)
        self.event("export.verified", pages=6, ok=True, sha256=self.files(self.text))
        self.event("pi.outcome", id="2", isError=False)
        self.event("tool_result", id="2", result=dict(ok=True, exported=True, pages=6))
        self.event("tool.applied", id="2")
        self.event("turn.done", gen=2, interrupted=False, receipt="2")
        self.reply("reopen", self.text)
        self.event("reopen.readback", ok=True, pages=6)
        self.event("result", model=MODEL, ok=True, m4=False, state="verified", pages=6, reopened=True, exported=True)

    def audit(self, targets=TARGETS):
        (self.path / "events.jsonl").write_text("\n".join(map(json.dumps, self.log)))
        return score(self.path, 6, targets)

    def get(self, kind, **attrs):
        return next(e for e in self.log if e["type"] == kind and all(e.get(k) == v for k, v in attrs.items()))

    def test_complete_and_times(self):
        row = self.audit()
        self.assertEqual(row["status"], "resume_verified", row)
        self.assertEqual(row["files"]["pptx"]["editable_texts"], 12)
        a, b = row["corrections"]
        self.assertEqual((a["block_ms"], a["onset_to_flush_ms"], a["end_to_correction_ms"]), (10, 20, 80))
        self.assertEqual(b["end_to_continue_ms"], 120)
        self.assertIsNone(b["onset_to_flush_ms"])
        self.get("audio.flushed", generation=1).pop("playing")
        self.assertIsNone(self.audit()["corrections"][0]["onset_to_flush_ms"])
        self.assertEqual(self.audit({1: "Different", 3: "Three"})["status"], "failed")

    def test_probe_is_separate_from_the_document_score(self):
        self.assertNotIn("side", self.audit())
        pos = self.log.index(self.get("edit.request", index=4))
        when = self.log[pos]["unix_ms"]
        self.log[pos:pos] = [
            dict(type="side.start", generation=2, unix_ms=when-3, after=4),
            dict(type="side.end", generation=2, unix_ms=when-2),
            dict(type="progress.local", generation=2, unix_ms=when-1, confirmed=4)]
        row = self.audit()
        self.assertEqual(row["status"], "resume_verified")
        self.assertTrue(row["side"]["correct_progress"])
        self.assertTrue(row["side"]["continued"])
        self.assertEqual(row["side"]["end_to_continue_ms"], 2)
        self.log[pos+2].update(type="interrupt", old=2, generation=3)
        self.assertTrue(self.audit()["side"]["interrupted"])
        self.assertFalse(self.audit()["side"]["continued"])

    def test_observe_and_title_provenance(self):
        for kind, attrs in [("plan.accepted", {}), ("pi.before", {}), ("plan.resume", {"generation": 2}),
                            ("keynote.reply", {"verb": "observe"}), ("tool.applied", {}), ("reopen.readback", {})]:
            with self.subTest(kind=kind):
                event = self.get(kind, **attrs)
                event["type"] = "missing"
                self.assertEqual(self.audit()["status"], "failed")
                event["type"] = kind
        self.get("tool_call", generation=1)["args"]["text"] = "Wrong"
        self.assertFalse(self.audit()["checks"]["title_only"])

    def test_no_duplicate_or_stale_dispatch(self):
        self.event("edit.request", generation=1, kind="insert", index=3)
        self.event("action", generation=0, state="submitted", index=0, kind="insert", window_id=123)
        row = self.audit()
        self.assertEqual((row["status"], row["old_writes"], row["old_actions"]), ("failed", 1, 1))
        self.assertFalse(row["checks"]["inserts"])

    def test_wrong_window_and_hidden_body_change(self):
        self.get("action", generation=1)["window_id"] = 555
        self.get("keynote.reply", generation=2, verb="replace")["result"][-1] = "Changed"
        checks = self.audit()["checks"]
        self.assertFalse(checks["native"])
        self.assertFalse(checks["same_document"])

    def test_artifact_checks_and_missing_m4(self):
        after = self.path.parent / "run.after"
        after.write_text("M4 110 3 0\n")
        self.assertFalse(self.audit()["checks"]["m4_disabled"])
        after.unlink()
        self.assertIsNone(self.audit()["m4_requests"])
        self.get("export.verified")["sha256"] = self.files(["Wrong", *self.text[1:]])
        self.assertFalse(self.audit()["files"]["pptx_ok"])
        (self.path / "Deck.key").write_bytes(b"bad")
        self.assertFalse(self.audit()["files"]["key_ok"])

    def test_recovery_cannot_skip_or_replay_steps(self):
        self.get("plan.resume", generation=2)["from"] = 2
        self.assertFalse(self.audit()["checks"]["reconciled"])
        self.get("tool_call", generation=2)["args"]["resume"] = False
        self.assertFalse(self.audit()["checks"]["title_only"])
        self.get("keynote.reply", verb="save")["result"][1] = "Unexpected"
        self.assertFalse(self.audit()["checks"]["export"])

    def test_incomplete_run_has_no_invented_second_latency(self):
        self.log = self.log[:self.log.index(self.get("speech.start", clip=2))]
        row = self.audit()
        self.assertEqual(row["status"], "incomplete")
        self.assertIsNone(row["corrections"][1]["end_to_correction_ms"])


if __name__ == "__main__":
    unittest.main()
