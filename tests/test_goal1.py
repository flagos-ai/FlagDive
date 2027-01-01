import hashlib
import json
from pathlib import Path
import unittest

from benchmarks import arena, osworld


def fixture(code):
    task = arena.TASKS[code]
    if code == "A1":
        rounds = [dict(idx=i, level=i//2+1, seed=f"A1-official-v1/L{i//2+1}/R{i%2+1}",
                       correct=False, outcome="timeout", flags=[], points=0) for i in range(10)]
        return dict(game="A1-cups", version="A1-cups v1.1", player={"type": "agent"}, level=None,
                    mode="ladder", seedBase="A1-official-v1", endedAt="end", rounds=rounds, score=0)
    meta = dict(version="0.5", role="agent", lang="en", mode="ladder", seed="live-01",
                id=task, edition="mujoco-wasm" if code == "E4" else
                "advanced" if code in ("B1","B2","B3","D1","D2","E1","E2") else "classic")
    rounds = [dict(meta, level=i, score=100*i, voided=False) for i in range(1,6)]
    return dict(meta, rounds=rounds, complete=True, initialLevel=1, average=300, valid=5)


class Arena(unittest.TestCase):
    def setUp(self):
        config = dict(revision=arena.REV, viewport=[1280,800], lang="en", track="solo",
                      policy="uniform", actor_sha256="a"*64, hz=10, unit_ms=1000, seconds=600,
                      service="upstream", model="MiniCPM-o-5_5", input="screen+audio", actions="mouse+keyboard")
        self.rows = [dict(config=config.copy(), task=k, report=fixture(k)) for k in arena.TASKS]

    def test_task_average(self):
        score = arena.aggregate(self.rows)
        self.assertEqual(score["overall"], 3600/13)
        self.assertEqual(score["audio_visual"], 300)

    def test_reject_mixing(self):
        for rows in [self.rows[:-1], self.rows+self.rows[:1]]:
            with self.assertRaises(ValueError):
                arena.aggregate(rows)
        for field, value in (("track","owl4b"), ("service","patched"), ("actions","AX"),
                             ("actor_sha256","b"*64)):
            with self.subTest(field=field), self.assertRaises(ValueError):
                arena.aggregate([*self.rows[:-1], dict(self.rows[-1], config=dict(self.rows[-1]["config"], **{field:value}))])

    def test_even_a_uniformly_retired_policy_cannot_be_scored(self):
        for overrides in ({"policy": "grounded"}, {"policy": "bounded"}, {"actor_sha256": ""},
                          {"hz": 1}, {"seconds": 10}):
            with self.subTest(overrides=overrides), self.assertRaises(ValueError):
                arena.aggregate([dict(r, config={**r["config"], **overrides}) for r in self.rows])

    def test_reject_rounds(self):
        for code, field, value in [("A1","points",90), ("A1","flags",["tab-hidden"]),
                                   ("A1","seed","custom"), ("B1","edition","classic"),
                                   ("C1","score",901), ("D1","lang","zh"), ("E4","voided",True)]:
            report = fixture(code)
            report["rounds"][0][field] = value
            with self.subTest(code=code, field=field), self.assertRaises(ValueError):
                arena.detailed_score(code, report)
        with self.assertRaises(ValueError):
            arena.detailed_score("B1", dict(fixture("B1"), complete=False))


class Verified(unittest.TestCase):
    def test_pilot(self):
        rows = {"z": list("abcdef"), "a": list("ghijkl"), "b":list("mnop")}
        result = osworld.pilot(rows, 4)
        self.assertEqual({d:len(v) for d,v in result.items()}, {"a":2,"b":1,"z":1})
        self.assertEqual(result, osworld.pilot({k:rows[k][::-1] for k in reversed(rows)}, 4))
        path = Path(__file__).resolve().parents[1] / "benchmarks/pilot50.json"
        self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(),
                         "e163058faf81ba19ba40e5ee4611abf58b58b578dbca1164c62f669832d5a55b")
        self.assertEqual(len({uid for ids in json.loads(path.read_bytes()).values() for uid in ids}), 50)

    def test_strict(self):
        rows = [dict(domain="os", id=i, steps=30, reward=r, status="evaluated")
                for i,r in enumerate([0,0.5,1])]
        tasks = {"os":[0,1,2]}
        rows[0]["status"] = "blocked"
        score = osworld.results(tasks, rows)
        self.assertEqual(score["strict"], 1/3)
        self.assertEqual(score["mean_reward"], 0.5)
        self.assertFalse(score["fully_evaluated"])
        for altered in [rows[:2], rows+rows[:1], [*rows[:2],dict(rows[2],steps=31)],
                        [*rows[:2],dict(rows[2],reward=True)], [*rows[:2],dict(rows[2],reward=float("nan"))]]:
            with self.assertRaises(ValueError):
                osworld.results(tasks, altered)

    def test_incompatible_osworld_runs_never_merge(self):
        tasks = {"os": ["a", "b"]}
        base = dict(ram="2G", model="MiniCPM-o-5_5", service="patched", track="solo",
                    screenshotSlices=1, screenshotPolicy="slots")
        a, b = [dict(domain="os", id=k, reward=0, status="timeout", steps=1, profile=base)
                for k in tasks["os"]]
        self.assertEqual(osworld.results(tasks, [a, b])["profile"], base)
        for change in ({"ram": "4G"}, {"service": "upstream"}, {"track": "owl4b"},
                       {"screenshotSlices": 4}, {"screenshotPolicy": "baseline"}):
            with self.assertRaises(ValueError):
                osworld.results(tasks, [a, dict(b, profile={**base, **change})])
        del b["profile"]
        with self.assertRaises(ValueError):
            osworld.results(tasks, [a, b])


class TraceAudit(unittest.TestCase):
    def test_refusal_does_not_count_as_a_post_or_leak_private_values(self):
        from benchmarks.arena_trace import metrics
        events = [
            dict(type="trial", code="A1", policy="uniform", track="solo", service="patched"),
            dict(type="input.request", id="a", action="type", text="private"),
            dict(type="input.rejected", id="a", reason="private"),
            dict(type="operator.cutoff", ms=12),
            dict(type="input.request", id="b", action="click", ms=12),
            dict(type="input.posted", id="b", ms=14),
            dict(type="result", ms=15, exported=False),
        ]
        r = metrics(events)
        self.assertIsNone(r["score"])
        self.assertEqual((r["posted"], r["clicks"], r["typed"], r["after_cutoff"]), (1,1,0,1))
        self.assertNotIn("private", json.dumps(r))
        with self.assertRaises(ValueError):
            metrics(events[:-1])
        with self.assertRaises(ValueError):
            metrics(events + [events[-2]])

    def test_a_valid_export_cannot_be_attached_to_another_trajectory(self):
        from benchmarks.arena_trace import metrics
        config = dict(policy="uniform", track="solo", service="patched")
        events = [dict(type="trial", code="A1", **config), dict(type="export"),
                  dict(type="result", ms=19, exported=True)]
        row = dict(task="A1", config=config, report=fixture("A1"))
        self.assertEqual(metrics(events, row)["score"], 0)
        with self.assertRaises(ValueError):
            metrics(events, dict(row, config=dict(config, track="owl4b")))
        with self.assertRaises(ValueError):
            metrics(events, dict(row, task="B1"))
