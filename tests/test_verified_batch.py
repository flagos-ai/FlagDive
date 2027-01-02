import contextlib
import csv
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from benchmarks.verified_batch import audit_pair, decisions, order, run, write


class Batch(unittest.TestCase):
    def test_published_pair_retains_all_assignments_and_links_receipts(self):
        import collections
        base = Path(__file__).parents[1] / "benchmarks"
        count = sum(map(len, json.loads((base / "pilot50.json").read_text()).values()))
        expected = [f"{track}-{i:03d}" for track in ("solo", "owl4b") for i in range(1, count+1)]
        with (base / "verified-receipts.csv").open() as stream:
            applied = collections.Counter()
            seen = set()
            for row in csv.DictReader(stream):
                key = (row["trial"], row["receipt"])
                self.assertNotIn(key, seen)
                seen.add(key)
                self.assertEqual(row["revision"], "377dbbe")
                applied[row["trial"]] += int(row["receipts"])
                self.assertEqual(int(row["units"]), sum(int(row[k]) for k in ("proposed","retired","unmarked")))
        with (base / "verified-starts.csv").open() as stream:
            reader = csv.DictReader(stream)
            legacy = (
                "trial revision status reward steps input_steps changed_input_steps waits terminal_posts "
                "proposals results applied early_results overtaking_results no_candidate stop_marker "
                "waits_with_input next_unit_proposed_input next_post_input next_post_wait "
                "next_post_stop_or_none desktop_to_first_input_ms desktop_to_changed_input_obs_ms"
            ).split()
            self.assertEqual(reader.fieldnames, legacy + [
                "guest_network", "typing_posts", "view_mismatches", "schema_version"])
            attempts = list(reader)
        self.assertEqual([r["trial"] for r in attempts], expected)
        self.assertEqual(set(applied), set(expected))
        for row in attempts:
            self.assertEqual(row["revision"], "377dbbe")
            self.assertEqual(int(row["applied"]), applied[row["trial"]])
            self.assertLessEqual(int(row["applied"]), int(row["results"]))
            self.assertEqual(int(row["steps"]), sum(int(row[k]) for k in ("input_steps","waits","terminal_posts")))
            self.assertEqual(row["schema_version"], "2")
            for field, steps in (("desktop_to_first_input_ms", "input_steps"),
                                 ("desktop_to_changed_input_obs_ms", "changed_input_steps")):
                if int(row[steps]) == 0:
                    self.assertEqual(row[field], "")
                else:
                    self.assertGreaterEqual(int(row[field]), 0)
            self.assertLessEqual(int(row["typing_posts"]), int(row["input_steps"]))
            if row["status"] != "evaluated":
                self.assertEqual(float(row["reward"]), 0)
        for a, b in zip(attempts[:count], attempts[count:]):
            self.assertEqual(a["guest_network"], b["guest_network"])

    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.cases = {"alpha": ["a", "b"], "beta": ["d", "c"]}
        self.keys = order(self.cases)
        self.plan = dict(profile={"actorHash": "a"*64}, order=self.keys,
                         review={k:"run" for k in self.keys})
        self.invoked = []

    def actor(self, key, folder):
        self.invoked.append(key)
        folder.mkdir()
        domain, uid = key.split("/")
        row = dict(domain=domain, id=uid, status="evaluated", steps=3, reward=.5,
                   profile=self.plan["profile"], guest_network="user")
        write(folder/"outcome.json", row)
        write(folder/"events.jsonl", dict(type="result", ms=100, **row))

    def batch(self, actor=None):
        with contextlib.redirect_stdout(io.StringIO()):
            return run(self.cases, self.root, self.plan, actor or self.actor)

    def test_review_cannot_change_order_or_drop_rows(self):
        self.assertEqual(self.keys, order({"beta":["c","d"],"alpha":["b","a"]}))
        plan = "\n".join(k+" run" for k in reversed(self.keys))
        self.assertEqual(decisions(self.keys, plan), self.plan["review"])
        for bad in ("", plan+"\nalpha/a run", plan.replace("run","pending"), plan.replace("run","skip")):
            with self.assertRaises(ValueError):
                decisions(self.keys, bad)

    def test_closed_pair_requires_common_permissions_settings_and_matching_reports(self):
        shared = dict(order=self.keys, review={k:"run" for k in self.keys})
        shared["review"][self.keys[3]] = "permission"
        folders = [self.root / name for name in ("solo", "owl4b")]
        for index, folder in enumerate(folders):
            profile = dict(track=folder.name, actorHash="ab"[index]*64, operatorHash="c"*64, screenshotSlices=4)
            def attempt(key, out):
                out.mkdir()
                domain, uid = key.split("/")
                reward = 1 if key in (self.keys[0], self.keys[index+1]) else .5
                row = dict(domain=domain, id=uid, status="evaluated", guest_network="user",
                           reward=reward, steps=3, profile=profile)
                write(out/"outcome.json", row)
                write(out/"events.jsonl", dict(type="result", ms=100, **row))
            with contextlib.redirect_stdout(io.StringIO()):
                run(self.cases, folder, dict(shared, profile=profile), attempt)

        def audit():
            return audit_pair(self.cases, shared, folders)

        counts = audit()
        self.assertEqual([counts[k] for k in ("both", "solo_only", "assisted_only", "neither")], [1]*4)
        for result in counts["tracks"].values():
            self.assertEqual((result["passed"], result["strict"], result["evaluated"]), (2, .5, 3))
        with self.assertRaisesRegex(ValueError, "track"):
            audit_pair(self.cases, shared, folders[::-1])
        with self.assertRaisesRegex(ValueError, "plan"):
            audit_pair(self.cases, dict(shared, review=self.plan["review"]), folders)
        plan = folders[1]/"plan.json"
        old = json.loads(plan.read_text())
        for change in (dict(operatorHash="e"*64), dict(screenshotSlices=1), dict(followup="cold")):
            plan.write_text(json.dumps(dict(old, profile=dict(old["profile"], **change))))
            with self.assertRaisesRegex(ValueError, "settings"):
                audit()
        plan.write_text(json.dumps(old))
        report = folders[0]/"outcomes.jsonl"
        report.write_text("\n".join(report.read_text().splitlines()[1:]))
        with self.assertRaisesRegex(ValueError, "disagree"):
            audit()
        report.unlink()
        before = self.snapshot()
        with self.assertRaises(FileNotFoundError):
            audit()
        self.assertEqual(self.snapshot(), before)

    def snapshot(self):
        return {p.relative_to(self.root): p.read_bytes() if p.is_file() else None
                for p in self.root.rglob("*")}

    def test_resume_retains_prior_attempt_and_blocked_denominator(self):
        self.plan["review"][self.keys[-1]] = "permission"
        def pause(key, folder):
            self.actor(key, folder)
            (self.root / "stop").touch()
        self.assertIsNone(self.batch(pause))
        self.assertFalse((self.root/"outcomes.jsonl").exists())
        (self.root / "stop").unlink()
        summary = self.batch()
        self.assertEqual((summary["assigned"], summary["passed"], summary["fully_evaluated"]), (4,0,False))
        self.assertEqual(summary["mean_reward"], .375)
        self.assertEqual(self.batch(), summary)
        self.assertEqual(self.invoked, self.keys[:-1])
        self.assertEqual(len((self.root/"outcomes.jsonl").read_text().splitlines()), 4)
        self.plan["profile"]["actorHash"] = "b"*64
        with self.assertRaisesRegex(ValueError,"changed"):
            self.batch()

    def test_paired_boundary_never_resamples_or_scores_a_partial_cohort(self):
        def advance(n):
            with contextlib.redirect_stdout(io.StringIO()):
                return run(self.cases, self.root, self.plan, self.actor, n)
        for n in (0, 5):
            with self.assertRaises(ValueError):
                advance(n)
        for n in (1, 1, 3, 2):
            self.assertIsNone(advance(n))
            self.assertFalse((self.root/"outcomes.jsonl").exists())
        self.assertEqual(self.invoked, self.keys[:3])
        self.assertEqual(advance(4)["assigned"], 4)
        self.assertEqual(self.invoked, self.keys)

    def test_no_retry_on_interruption_or_result_mismatch(self):
        def interrupt(key, folder):
            self.actor(key, folder)
            raise RuntimeError("stopped")
        with self.assertRaises(RuntimeError):
            self.batch(interrupt)
        outcome = self.root / "001" / "outcome.json"
        row = json.loads(outcome.read_text())
        outcome.write_text(json.dumps(dict(row, reward=1)))
        with self.assertRaisesRegex(ValueError, "disagrees"):
            self.batch()
        outcome.unlink()
        with self.assertRaisesRegex(ValueError, "Unresolved"):
            self.batch()
        self.assertEqual(self.invoked, self.keys[:1])

    def test_public_network_cannot_replace_a_reviewed_private_run(self):
        self.plan["review"][self.keys[0]] = "isolated"
        with self.assertRaisesRegex(ValueError, "guest network"):
            self.batch()
        self.assertEqual(self.invoked, self.keys[:1])

    def test_internal_guest_preserves_the_original_denominator_and_actor(self):
        from benchmarks.verified_batch import read_row
        self.plan["review"][self.keys[0]] = "isolated"
        write(self.root/"plan.json", self.plan)
        folder = self.root / "001"
        folder.mkdir()
        domain, uid = self.keys[0].split("/")
        row = dict(domain=domain, id=uid, status="evaluated", steps=1, reward=0,
                   guest_network="internal", profile=self.plan["profile"])
        write(folder/"outcome.json", row)
        write(folder/"events.jsonl", dict(type="result", ms=100, **row))
        summary = self.batch()
        self.assertEqual((summary["assigned"], summary["profile"]), (len(self.keys), row["profile"]))
        self.assertEqual(summary["guest_networks"]["internal"], {"assigned":1,"passed":0,"evaluated":1})
        self.assertEqual(summary["guest_networks"]["user"]["assigned"], 3)
        self.assertEqual(self.invoked, self.keys[1:])
        with self.assertRaisesRegex(ValueError, "guest network"):
            read_row(folder, self.keys[0], "run", row["profile"])

    def invoke_cli(self, *args):
        from unittest.mock import patch
        from benchmarks import verified_batch as batch

        argv = ["verified_batch", str(self.root), "--full", "--review", str(self.root / "review"), *map(str, args)]
        output = io.StringIO()
        with patch("sys.argv", argv), patch.object(batch.osworld, "cohort", return_value={"app": ["a"]}), \
                patch.object(batch.os, "umask"), contextlib.redirect_stdout(output):
            batch.main()
        return output.getvalue()

    def test_paired_timeout_diagnostic_is_read_only_and_never_earns_credit(self):
        import hashlib
        from unittest.mock import patch
        from benchmarks import osworld

        spec = self.root / "evaluation_examples/examples/app/a.json"
        spec.parent.mkdir(parents=True)
        spec.write_bytes(b"{}")
        (self.root / "review").write_text("app/a isolated\n")
        folders = [self.root / name for name in ("solo", "owl4b")]
        for folder in folders:
            profile = dict(track=folder.name, actorHash="a"*64, operatorHash="b"*64, timeoutAudit=True)
            (folder / "001").mkdir(parents=True)
            write(folder / "plan.json", dict(revision=osworld.REV, specs=hashlib.sha256(spec.read_bytes()).hexdigest(),
                                             full=True, order=["app/a"], review={"app/a": "isolated"}, profile=profile))
            row = dict(domain="app", id="a", profile=profile, guest_network="internal",
                       status="timeout", steps=1, reward=0, timeout_check=1)
            write(folder / "001/outcome.json", row)
            write(folder / "001/events.jsonl", dict(type="result", ms=10, **row))
            write(folder / "outcomes.jsonl", row)

        before = self.snapshot()
        with patch("benchmarks.verified_batch.subprocess") as actor:
            result = json.loads(self.invoke_cli("--audit-pair", *folders))
            self.assertEqual(actor.mock_calls, [])
        self.assertEqual(self.snapshot(), before)
        self.assertEqual((result["assigned"], result["neither"]), (1, 1))
        for track in result["tracks"].values():
            self.assertEqual((track["passed"], track["evaluated"], track["strict"]), (0, 0, 0))

    def test_timeout_batch_rejects_nonisolated_run_before_creating_output(self):
        from unittest.mock import patch

        spec = self.root / "evaluation_examples/examples/app/a.json"
        spec.parent.mkdir(parents=True)
        spec.write_bytes(b"{}")
        (self.root / "review").write_text("app/a run\n")
        out = self.root / "output"
        with patch("benchmarks.verified_batch.subprocess") as actor:
            actor.check_output.return_value = b'{"timeoutAudit": true}'
            with self.assertRaisesRegex(ValueError, "requires isolated guests"):
                self.invoke_cli("--out", out)
            actor.run.assert_not_called()
        self.assertFalse(out.exists())

    def test_timeout_profile_requires_isolation_even_without_diagnostic(self):
        from benchmarks import osworld

        profile = dict(track="solo", timeoutAudit=True, actorHash="a"*64, operatorHash="b"*64)
        shared = dict(order=self.keys, review=self.plan["review"])
        plan = dict(shared, profile=profile)
        folder = self.root / "solo"
        folder.mkdir()
        write(folder / "plan.json", plan)
        with self.assertRaisesRegex(ValueError, "requires isolated guests"):
            audit_pair(self.cases, shared, [folder, self.root / "owl4b"])
        row = dict(profile=profile, domain="app", id="a", status="timeout", steps=0, reward=0)
        with self.assertRaisesRegex(ValueError, "isolated"):
            osworld.results({"app": ["a"]}, [dict(row, guest_network="user")])
        allowed = [dict(row, guest_network="internal"), dict(row, status="blocked", reason="permission")]
        for record in allowed:
            self.assertEqual(osworld.results({"app": ["a"]}, [record])["strict"], 0)
