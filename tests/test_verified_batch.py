import contextlib
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from benchmarks.verified_batch import decisions, order, run, write


class Batch(unittest.TestCase):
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
