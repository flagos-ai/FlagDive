import csv
import hashlib
import json
from pathlib import Path
import random
import unittest

from benchmarks import arena, osworld


class WrapperYieldEvidence(unittest.TestCase):
    def test_paired_files_and_unit_counts(self):
        # Offline integrity check only. No imports from this test in the actor.
        path = Path(__file__).resolve().parents[1] / "benchmarks" / "wrapper-yield.csv"
        with path.open(encoding="utf-8", newline="") as stream:
            rows = list(csv.DictReader(stream))
        pairs = {}
        arms = ("base", "yield", "resume")
        self.assertEqual(len(rows), 60)
        for i, row in enumerate(rows):
            self.assertEqual((row["arm"], int(row["pair"])), (arms[i // 20], i % 20))
            material = (row["seed"], row["city"], row["initial"])
            self.assertEqual(pairs.setdefault(i % 20, material), material)
            rng = random.Random(row["seed"])
            cities = rng.sample(("成都", "广州", "杭州", "上海", "深圳"), 5)
            number = rng.sample(range(10000, 100000), 5)[cities.index(row["city"])]
            wanted = str(number).encode()
            self.assertEqual(row["expected"], hashlib.sha256(wanted).hexdigest())
            self.assertRegex(row["final"], r"^[0-9a-f]{64}$")
            size = int(row["size"])
            if not size:
                self.assertEqual(row["final"], hashlib.sha256(b"").hexdigest())
            matches = [len(b) for b in (wanted, wanted + b"\n")
                       if hashlib.sha256(b).hexdigest() == row["final"]]
            self.assertEqual(int(row["exact"]), int(bool(matches)))
            if matches:
                self.assertEqual(size, matches[0])
            self.assertLessEqual(len(row["posts"].split()), 8)
            self.assertEqual(int(row["reserved"]), sum(int(v) for k, v in row.items()
                                                      if k.startswith("reserve_")))
            self.assertLessEqual(int(row["reserved"]), int(row["challenges"]))
            self.assertLessEqual(int(row["partial_after_call"]), int(row["partial"]))
            self.assertLessEqual(int(row["multi"]), int(row["units"]))
            if not int(row["wire_mismatch"]):
                self.assertEqual(row["parsed"], row["wire"])
        self.assertEqual(len({m[0] for m in pairs.values()}), 20)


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

    def test_full_batch_holds_back_score_for_missing_reports_unknown_posts_or_bad_clocks(self):
        import tempfile
        from benchmarks import arena_batch as batch
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for entry in self.rows:
                entry["config"]["source"] = "display"
            cfg = self.rows[0]["config"]
            batch.write(root/"plan.json", dict(order=list(arena.TASKS), config=cfg, content="f"*64, controls_sha256="c"*64,
                                               lobbies={k:"b"*64 for k in arena.TASKS}))

            def trace(code):
                rows = [dict(type="trial", code=code, content="f"*64, **cfg),
                        dict(type="controls", sha256="c"*64),
                        dict(type="lobby", prompt_sha256="b"*64),
                        dict(type="ready", input_hz=16000, video_hz=10, unit_ms=1000, model=cfg["model"])]
                for i in range(10):
                    rows.extend([dict(type="source.image", serial=i, ready_us=i*100000),
                                 dict(type="source.pcm", index=i, read_us=i*100000),
                                 dict(type="capture", id=i, ms=i*100, capture_ms=10, serial=i),
                                 dict(type="frame", index=i, t_ms=i*100, held=False, age_ms=2,
                                      capture_id=i, slot_rtt_ms=1, received=i+1),
                                 dict(type="image.accepted", index=i)])
                return rows + [dict(type="unit.done", index=0, start_ms=0), dict(type="input.end", terminal=True),
                               dict(type="drained"), dict(type="session.done", samples=16000, unapplied=0),
                               dict(type="closed", frames=10, accepted=10, errors=0),
                               dict(type="export"), dict(type="result", ms=1100, code=code, exported=True, status=0)]

            def log(code, records):
                (root/code/"events.jsonl").write_text("".join(json.dumps(e)+"\n" for e in records))

            for entry in self.rows:
                code = entry["task"]
                (root/code).mkdir()
                batch.write(root/(code+".exit"), 0)
                batch.write(root/code/"entry.json", entry)
                log(code, trace(code))
            self.assertEqual(batch.audit(root)["score"], arena.aggregate(self.rows))
            for change in ("clock", "drain", "unknown", "late", "exit", "wrong_unit"):
                rows = trace(code)
                if change == "clock":
                    rows[-4]["samples"] -= 1
                elif change == "drain":
                    del rows[-5]
                elif change == "wrong_unit":
                    next(e for e in rows if e["type"] == "unit.done")["start_ms"] = 1000
                elif change == "unknown":
                    rows.insert(2, dict(type="input.request", id="x", action="key"))
                elif change == "late":
                    rows[-2:-2] = [dict(type="input.request", id="x", action="key"),
                                   dict(type="input.posted", id="x")]
                else:
                    rows[-1]["status"] = 1
                log(code, rows)
                self.assertIsNone(batch.audit(root)["score"], change)
            rows = trace(code)
            next(e for e in rows if e["type"] == "image.accepted")["index"] = 1
            log(code, rows)
            with self.assertRaisesRegex(ValueError, "Missing image receipt"):
                batch.audit(root)
            rows = trace(code)
            rows[1]["sha256"] = "0"*64
            log(code, rows)
            with self.assertRaisesRegex(ValueError, "control profile"):
                batch.audit(root)
            rows = trace(code)
            rows[0]["source"] = "browser"
            log(code, rows)
            with self.assertRaisesRegex(ValueError, "source"):
                batch.audit(root)
            rows = trace(code)
            rows[2]["prompt_sha256"] = "0"*64
            log(code, rows)
            with self.assertRaisesRegex(ValueError, "Prompt differs"):
                batch.audit(root)
            rows[0]["actor_sha256"] = "0"*64
            log(code, rows)
            with self.assertRaisesRegex(ValueError, "actor_sha256"):
                batch.audit(root)
            (root/code/"entry.json").unlink()
            rows = trace(code)
            del rows[-2]
            rows[-1]["exported"] = False
            log(code, rows)
            report = batch.audit(root)
            self.assertIsNone(report["score"])
            self.assertEqual(report["attempts"][-1]["export"], "missing")

    def test_arena_preflight_requires_each_lobby_once_and_never_forwards_digests(self):
        import tempfile
        from unittest.mock import patch
        from benchmarks import arena_batch as batch
        profile = dict(config=dict(self.rows[0]["config"], source="display"), content="c"*64, controls_sha256="c"*64)
        lines = [f"{key} {name} {'a'*64}" for key, name in arena.TASKS.items()]
        with tempfile.TemporaryDirectory() as tmp, patch.object(batch.subprocess, "check_output",
                                                               return_value=json.dumps(profile)) as actor:
            prompts = Path(tmp)/"lobbies"
            for invalid in (lines[1:], lines + lines[:1], [lines[0][:-1], *lines[1:]]):
                prompts.write_text("\n".join(invalid))
                with self.assertRaises(ValueError):
                    batch.plan("upstream", "solo", prompts)
            actor.assert_not_called()
            prompts.write_text("\n".join(reversed(lines)))
            plan = batch.plan("upstream", "solo", prompts)
            actor.assert_called_once_with(["node", batch.ACTOR, "--profile", "upstream", "solo"])
            self.assertEqual(plan["order"], list(arena.TASKS))
            self.assertEqual(plan["lobbies"], dict.fromkeys(arena.TASKS, "a"*64))

    def test_arena_batch_stops_without_launching_or_reusing_a_second_guest(self):
        import tempfile
        from unittest.mock import patch
        from benchmarks import arena_batch as batch
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)/"cohort"
            config = self.rows[0]["config"]
            spec = dict(order=list(arena.TASKS), config=config)
            def stop(args, **kwargs):
                self.assertEqual(args[-3:], ["upstream", "600", "solo"])
                self.assertEqual(kwargs["env"]["FD_ARENA_ACTOR"], config["actor_sha256"])
                (out/"stop").touch()
                return batch.subprocess.CompletedProcess(args, 1)
            with patch.dict(batch.os.environ, FD_GUEST="/bin/sh"), patch.object(batch, "plan", return_value=spec), \
                    patch.object(batch.subprocess, "run", side_effect=stop) as actor:
                self.assertIsNone(batch.launch(out, "upstream", "solo", Path("prompts")))
                with self.assertRaises(FileExistsError):
                    batch.launch(out, "upstream", "solo", Path("prompts"))
                actor.assert_called_once()
            self.assertTrue((out/"A1.exit").is_file())
            self.assertFalse((out/"audit.json").exists())

    def test_task_average(self):
        score = arena.aggregate(self.rows)
        self.assertEqual(score["overall"], 3600/13)
        self.assertEqual(score["audio_visual"], 300)

    def test_exposure_is_secondary_to_all_thirteen_scores(self):
        from benchmarks.transfer import summarize
        path = Path(__file__).resolve().parents[1]/"benchmarks"/"exposure.json"
        prior = json.loads(path.read_bytes())
        report = summarize("arena", self.rows, prior)
        self.assertEqual(report["official"], arena.aggregate(self.rows))
        self.assertEqual(report["official"]["overall"], report["exposure"]["all"]["mean"])
        self.assertEqual(report["exposure"]["prior_runs"]["n"], 2)
        self.assertEqual(report["exposure"]["no_prior_run_recorded"]["n"], 11)
        with self.assertRaises(ValueError):
            summarize("arena", self.rows[:-1], prior)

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
    def test_result_and_consumption_order_follow_proposal_rank_even_on_same_ms(self):
        from benchmarks.arena_trace import receipt_order
        def rows(kind, keys, ms):
            return [dict(type=kind, id=k, ms=ms, result=dict(
                posted=False, status="repeated_without_change", review="check_goal")) for k in keys]
        events = rows("tool_call", "abc", 50) + rows("tool_result", "cab", 75)
        events += rows("tool.applied", "abc", 90)
        audit = receipt_order(events)
        self.assertEqual((audit["result_descents"], audit["applied_descents"]), (1, 0))
        self.assertEqual((audit["reply_p50_ms"], audit["reply_p95_ms"]), (25, 25))
        self.assertEqual((audit["no_effect_refusals"], audit["no_effect_reviews"]), (3, 3))
        missing = receipt_order(events[:2] + events[3:6])
        self.assertEqual((missing["ranked_results"], missing["unranked_results"]), (2, 1))
        self.assertEqual(missing["ranked_applied"], 0)
        for bad in [events + events[-1:], events + events[3:4], events[3:] + events[:3]]:
            with self.assertRaises(ValueError):
                receipt_order(bad)

    def test_source_intervals_preserve_empty_mixed_and_open_spans(self):
        from benchmarks.arena_trace import source_intervals
        def pair(n, serial):
            return [dict(type="input.request", seq=n, id=str(n), action="drag", text="private"),
                    dict(type="input.posted", seq=n, id=str(n), through=serial)]
        images = [dict(type="source.image", serial=i, ready_us=t)
                  for i, t in enumerate([1, 300001, 599999, 705000])]
        events = [images[0], *pair(1, 0), images[1], pair(2, 1)[0], images[2],
                  *pair(3, 2), *pair(4, 2), images[3], *pair(5, 3)]
        rows = {r["group"]: r for r in source_intervals(events)}
        self.assertEqual(sum(r["intervals"] for r in rows.values()), 3)
        self.assertEqual(rows["drag"]["at_least_300_ms"], 1)
        self.assertEqual(rows["no_post"]["at_least_300_ms"], 0)
        self.assertEqual(rows["multiple"]["intervals"], 1)
        self.assertIsNone(rows["open"]["p95_ms"])
        self.assertEqual(rows["open"]["trailing_posts"], 1)
        self.assertNotIn("private", str(rows))
        for invalid in [pair(1, 0), [images[0], *pair(1, True)], [images[0], pair(1, 0)[1]]]:
            with self.assertRaises(ValueError):
                list(source_intervals(invalid))

    def test_source_clock_joins_by_original_serial_and_counts_held_frames(self):
        from benchmarks.arena_trace import source_clock
        images = [dict(serial=i, ready_us=t) for i, t in enumerate([10_000, 50_000, 280_000])]
        audio = [dict(index=i, read_us=t) for i, t in enumerate([100_000, 205_000, 270_000])]
        captures = [dict(id=3, serial=1), dict(id=7, serial=2)]
        frames = [dict(index=i, capture_id=c) for i, c in enumerate([3, 3, 7])]
        data = source_clock(images, audio, captures, frames)
        self.assertEqual(data, dict(source_slots=3, read_minus_image_p50_ms=50,
                                    read_minus_image_p95_ms=155, audio_slot_max_ms=105))
        self.assertIsNone(source_clock([], [], captures, frames)["read_minus_image_p50_ms"])
        with self.assertRaisesRegex(ValueError, "Invalid source clock"):
            source_clock(images, audio[1:], captures, frames)
        with self.assertRaisesRegex(ValueError, "Missing source clock binding"):
            source_clock(images[:-1], audio, captures, frames)

    def test_receipts_and_observations_have_separate_denominators(self):
        from benchmarks.arena_trace import metrics
        events = [dict(type="trial", code="A2", policy="uniform", track="solo", service="patched")]
        for ident in ("changed","same","unseen","interrupted","unconfirmed"):
            events.append(dict(type="input.request", id=ident, action="key"))
            if ident != "unconfirmed":
                events.append(dict(type="input.posted", id=ident))
        events += [dict(type="input.review", id="changed", changed=True),
                   dict(type="input.review", id="same", changed=False),
                   dict(type="input.review", id="unseen"),
                   dict(type="result", ms=20, exported=False)]
        row = metrics(events)
        self.assertEqual([row[x] for x in ("posted","screen_changed","screen_unchanged",
                                          "effect_unknown","posting_unknown")], [4,1,1,2,1])
        for ident in ("changed","unconfirmed"):
            with self.assertRaisesRegex(ValueError, "Invalid input review"):
                metrics(events[:-1]+[dict(type="input.review", id=ident, changed=True), events[-1]])

    def test_operator_loss_leaves_an_unknown_post_and_exposes_late_events(self):
        from benchmarks.arena_trace import metrics
        events = [dict(type="trial", code="C2", policy="uniform", track="solo", service="patched"),
                  dict(type="input.request", id="a", action="key"),
                  dict(type="revoked", reason="unexpected host exit"),
                  dict(type="input.unknown", id="a"),
                  dict(type="result", ms=20, exported=False)]
        row = metrics(events)
        self.assertEqual([row[x] for x in ("posting_unknown","posted","refused","events_after_result")], [1,0,0,0])
        self.assertEqual(metrics(events+[dict(type="pi.after")])["events_after_result"], 1)
        legacy = events[:3]+[events[-1], dict(type="pi.after"), dict(type="pi.outcome"),
                             dict(type="input.rejected", id="a", reason="This operation was aborted")]
        row = metrics(legacy)
        self.assertEqual([row[x] for x in ("posting_unknown","posted","refused","events_after_result")], [1,0,0,3])
        early_abort = events[:3]+[legacy[-1], events[-1]]
        self.assertEqual(metrics(early_abort)["posting_unknown"], 1)
        self.assertEqual(metrics(early_abort)["refused"], 0)
        confirmed = early_abort[:2]+[dict(type="input.withheld", id="a")]+early_abort[2:]
        row = metrics(confirmed)
        self.assertEqual([row[x] for x in ("requested","withheld","posting_unknown","refused")], [1,1,0,1])
        with self.assertRaisesRegex(ValueError, "Contradictory"):
            metrics(confirmed[:-1]+[dict(type="input.posted", id="a"), events[-1]])
        with self.assertRaisesRegex(ValueError, "Contradictory"):
            metrics(events[:-1]+[dict(type="input.rejected", id="a", reason="target_changed"), events[-1]])
        with self.assertRaisesRegex(ValueError, "Contradictory"):
            metrics(events+[dict(type="input.posted", id="a")])

    def test_partial_download_is_retained_and_never_scores(self):
        from benchmarks.arena_trace import metrics
        config = dict(policy="uniform", track="solo", service="patched")
        events = [dict(type="trial", code="C1", **config), dict(type="export", rounds=2),
                  dict(type="result", ms=20, exported=True)]
        report = fixture("C1")
        report.update(complete=False, valid=2, average=150, rounds=report["rounds"][:2])
        entry = dict(task="C1", config=config, report=report)
        row = metrics(events, entry)
        self.assertEqual((row["score"], row["rounds"], row["export_status"]), (None, 2, "incomplete"))
        with self.assertRaises(ValueError):
            arena.detailed_score("C1", report)
        with self.assertRaises(ValueError):
            metrics(events)
        events[1]["rounds"] = 3
        with self.assertRaises(ValueError):
            metrics(events, entry)

    def test_conflict_counter_tracks_original_batch_and_only_unposted_work(self):
        from benchmarks.arena_trace import metrics
        events = [dict(type="trial", code="C2", policy="uniform", track="solo", service="patched")]
        def event(kind, id, **more):
            events.append(dict(type=kind, id=id, ms=1, **more))
        event("tool_call", "old", name="click")
        event("unit.done", "prior")
        for ident in ["sent", "pending", "blocked", "up"]:
            event("tool_call", ident, name="key")
        event("input.request", "sent", action="key")
        event("tool_call", "end", name="finish")
        event("unit.done", "current")
        for ident in ["old", "pending", "blocked", "up"]:
            event("input.request", ident, action="release" if ident == "up" else "key")
        for ident in ["sent", "old", "pending", "up"]:
            event("input.posted", ident)
        event("result", "trial", exported=False)
        row = metrics(events)
        self.assertEqual((row["conflicting_requests"], row["conflicting_posts"]), (2, 1))
        self.assertEqual(row["export_status"], "missing")

    def test_distinguish_capture_rate_transport_and_sampling(self):
        from benchmarks.arena_trace import delivery
        captures = [dict(id=i, ms=i*125, capture_ms=83, stamp="same") for i in range(12)]
        frames = [dict(capture_id=c, received=n, held=held, t_ms=i*100, slot_rtt_ms=22)
                  for i, (c, n, held) in enumerate([(3, 3, False), (3, 3, True), (5, 4, False),
                                                  (5, 4, True), (5, 4, True), (7, 6, False)])]
        # One fewer capture than slots, one missing at the receiver, one skipped.
        stats = delivery(captures, frames)
        self.assertEqual([stats[k] for k in ("source_span","received_span","distinct")], [5,4,3])
        self.assertEqual(stats["source_shortfall"], 1)
        self.assertEqual((stats["source_hz"],stats["distinct_hz"]), (8,5))
        self.assertIsNone(delivery([], [])["distinct_hz"])
        self.assertIsNone(delivery(captures, frames[:2])["source_hz"])
        for field, value in [("held", True), ("received", 7), ("capture_id", 1)]:
            with self.assertRaises(ValueError):
                delivery(captures, [*frames[:2], dict(frames[2], **{field:value})])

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


class Exposure(unittest.TestCase):
    def test_exposure_never_removes_unscored_or_partial_assignments(self):
        from benchmarks.transfer import summarize
        base = Path(__file__).resolve().parents[1] / "benchmarks"
        prior = json.loads((base/"exposure.json").read_bytes())
        pilot = json.loads((base/"pilot50.json").read_bytes())
        profile = {"actorHash": "a"*64}
        rows = [dict(domain=d, id=k, status="evaluated", reward=.5, steps=1, profile=profile)
                for d, ids in pilot.items() for k in ids]
        rows[0].update(status="blocked", reward=0, steps=0)
        rows[1].update(reward=1)
        report = summarize("osworld", rows, prior)
        self.assertEqual(report["official"]["strict"], 1/50)
        self.assertFalse(report["official"]["fully_evaluated"])
        self.assertEqual(report["exposure"]["all"], {"n":50, "sum":1, "mean":1/50})
        self.assertEqual(report["exposure"]["prior_runs"]["n"], 3)
        self.assertEqual(report["exposure"]["no_prior_run_recorded"]["n"], 47)
        with self.assertRaises(ValueError):
            summarize("osworld", rows[1:], prior)
        with self.assertRaises(ValueError):
            summarize("osworld", [*rows[:-1], dict(rows[-1], profile={"actorHash": "b"*64})], prior)
        with self.assertRaises(ValueError):
            summarize("osworld", rows, {"osworld": ["unknown"]})
        for row in rows:
            row["profile"] = {}
        with self.assertRaises(ValueError):
            summarize("osworld", rows, prior)
