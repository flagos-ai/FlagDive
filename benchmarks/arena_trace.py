"""Post-run audit. Never import this module in the real-time actor."""
import argparse
import collections
import csv
import hashlib
import json
import math
from pathlib import Path
import re
import statistics
import sys

if __package__:
    from .arena import TASKS, detailed_score, fields, require
else:
    from arena import TASKS, detailed_score, fields, require


def quantiles(xs):
    if not xs:
        return None, None
    return statistics.median(xs), sorted(xs)[math.ceil(.95 * len(xs))-1]


def delivery(captures, frames):
    """Account for repeated slots within the sampled range, excluding pre-roll and drain."""
    durations = [c["capture_ms"] for c in captures]
    p50, p95 = quantiles(durations)
    rtt50, rtt95 = quantiles([f["slot_rtt_ms"] for f in frames])
    counts = dict(capture_p50_ms=p50, capture_p95_ms=p95, slot_rtt_p50_ms=rtt50,
                  slot_rtt_p95_ms=rtt95, source_hz=None, distinct_hz=None, source_span=None,
                  received_span=None, distinct=None, source_shortfall=None)
    if not frames:
        return counts
    by_id = {c["id"]: c["ms"] for c in captures}
    require(len(by_id) == len(captures), "Duplicate capture")
    previous = None
    for f in frames:
        require(f["capture_id"] in by_id, "Missing source capture")
        if previous:
            advance = f["capture_id"] - previous["capture_id"]
            delivered = f["received"] - previous["received"]
            require(0 <= delivered <= advance and bool(advance) == bool(delivered)
                    and f["held"] is (advance == 0), "Inconsistent sampling counters")
        else:
            require(f["held"] is False, "Missing initial slot")
        previous = f
    start, end = frames[0]["capture_id"], frames[-1]["capture_id"]
    span = end - start + 1
    received = frames[-1]["received"] - frames[0]["received"] + 1
    distinct = len({f["capture_id"] for f in frames})
    elapsed = by_id[end] - by_id[start]
    seconds = (frames[-1]["t_ms"] - frames[0]["t_ms"] + 100) / 1000
    require(seconds > 0 and (elapsed > 0 or span == 1), "Invalid sample clock")
    counts.update(source_hz=round((span-1)*1000/elapsed, 3) if elapsed else None,
                  distinct_hz=round(distinct/seconds, 3), source_span=span, received_span=received,
                  distinct=distinct, source_shortfall=max(0, len(frames)-span))
    return counts


def metrics(events, entry=None):
    """Return allowlisted counts only. No action arguments or local paths."""
    grouped = collections.defaultdict(list)
    for index, event in enumerate(events):
        if event["type"] == "result":
            result_at = index
        grouped[event["type"]].append(event)
    def last(name):
        return (grouped[name] or [{}])[-1]

    t = last("trial")
    task, policy = t["code"], t.get("policy", "baseline")
    require(task in TASKS and policy in ("grounded", "bounded", "baseline", "uniform"), "Unknown profile")
    require(t["track"] in ("solo", "owl4b") and t["service"] in ("upstream", "patched"), "Unknown actor")
    require(len(grouped["trial"]) == 1 and len(grouped["result"]) == 1, "Pending or mixed run")
    summary = last("closed")
    frames = grouped["frame"]
    accepted, held = len(grouped["image.accepted"]), sum(f["held"] for f in frames)
    p50, p95 = quantiles([f["age_ms"] for f in frames])
    n = len(frames)
    clean = (n > 0 and n == accepted == summary.get("accepted") == summary.get("frames")
             and n == len(grouped["unit.done"]) * 10 and len(grouped["drained"]) == 1
             and last("session.done").get("unapplied") == 0 and not summary.get("errors")
             and all(f["index"] == i and f["t_ms"] == i * 100 for i, f in enumerate(frames)))
    finish = last("input.end")
    ending = ("terminal" if finish.get("terminal") else "finish" if finish.get("finish")
              else "budget" if finish else "operator" if last("revoked").get("reason") == "operator stop"
              else "failed")
    posts = {x["id"] for x in grouped["input.posted"]}
    marked = {x["id"] for x in grouped["input.unknown"]}
    requested = {x["id"] for x in grouped["input.request"]}
    # A cancelled Pi callback cannot establish whether the host received
    # input, even if cancellation preceded the terminal result. Older
    # clients only recorded explicit host refusals via the Pi reason.
    withheld = {x["id"] for x in grouped["input.withheld"]}
    require(withheld <= requested and not withheld & posts and len(withheld) == len(grouped["input.withheld"]),
            "Contradictory host disposition")
    legacy = {"retired", "target_changed", "scene_changed", "expired_target", "nothing_held", "release_required"}
    refusals = [x for i, x in enumerate(events) if i < result_at and x["type"] == "input.rejected"]
    refused = [x.get("id") for x in refusals if x.get("id") not in requested
               or x["id"] in withheld or x.get("reason") in legacy]
    unknown = requested - posts - withheld - set(refused)
    require(marked <= unknown and len(marked) == len(grouped["input.unknown"]),
            "Contradictory input disposition")
    kinds = collections.Counter(e["action"] for e in grouped["input.request"] if e["id"] in posts)
    require(len(posts) == len(grouped["input.posted"]) == sum(kinds.values()), "Unmatched browser post")
    reviews = {x["id"]: x.get("changed") for x in grouped["input.review"]}
    require(reviews.keys() <= posts and len(reviews) == len(grouped["input.review"])
            and all(v is None or type(v) is bool for v in reviews.values()), "Invalid input review")
    changed = sum(v is True for v in reviews.values())
    unchanged = sum(v is False for v in reviews.values())
    # Treat simultaneous events using stream order rather than a rounded clock.
    late = 0
    sealed = False
    unit, conflicts, submitted = set(), set(), set()
    for x in events:
        if x["type"] == "tool_call":
            if x["name"] == "finish":
                conflicts.update(unit)
            else:
                unit.add(x["id"])
        if x["type"] == "unit.done":
            unit.clear()
        if x["type"] == "input.request" and x["id"] in conflicts and x["action"] != "release":
            submitted.add(x["id"])
        if x["type"] in ("operator.cutoff", "input.end", "revoked"):
            sealed = True
        if sealed and x["type"] == "input.request":
            late += 1
    score = None
    status, rounds = "missing", None
    if entry is not None:
        require(entry["task"] == task and entry["config"] == {k:v for k,v in t.items()
                if k not in ("ms", "type", "code", "content")}, "Entry and trial disagree")
        require(last("result").get("exported") is True and len(grouped["export"]) == 1, "Unconfirmed export")
        report = entry["report"]
        rounds = len(report["rounds"])
        require(last("export").get("rounds", rounds) == rounds, "Inconsistent export length")
        if task != "A1" and report.get("complete") is False:
            # An interrupted or voided run can still produce a download.
            # Retain its counters without accepting the partial average.
            fields(report, id=TASKS[task], role="agent", mode="ladder", lang="en", initialLevel=1)
            require(isinstance(report["rounds"], list) and 1 <= rounds <= 5, "Bad partial export")
            status = "incomplete"
        else:
            score = detailed_score(task, report)
            status = "validated"
    else:
        require(not grouped["export"] and not last("result").get("exported"), "Missing recorded export")
    return dict(task=task, policy=policy, track=t["track"], service=t["service"], score=score,
                export_status=status, rounds=rounds, conflicting_requests=len(submitted),
                conflicting_posts=len(submitted & posts),
                requested=len(requested), withheld=len(requested-posts-unknown),
                posting_unknown=len(unknown), events_after_result=len(events)-result_at-1,
                screen_changed=changed, screen_unchanged=unchanged, effect_unknown=len(posts)-changed-unchanged,
                ending=ending, media_drained=int(clean), units=len(grouped["unit.done"]),
                sent=summary.get("frames"), frames=n, accepted=accepted, held=held, gap_events=len(grouped["rtc.gap"]),
                recovered=len(grouped["rtc.caught_up"]), age_p50_ms=p50, age_p95_ms=p95,
                nonzero_pcm=summary.get("sound"), generated_packets=summary.get("output_packets"),
                calls=len(grouped["tool_call"]), applied=len(grouped["tool.applied"]),
                refused=len(refused), retired=len(grouped["tool.retired"]),
                watches=len(grouped["observe.chosen"]), posted=len(posts), clicks=kinds["click"],
                keys=kinds["key"], moves=kinds["move"], drags=kinds["drag"], typed=kinds["type"],
                holds=kinds["hold"], releases=kinds["release"],
                stable_region=sum(x["status"] == "stable_target" for x in grouped["target.review"]),
                after_cutoff=late, actor_ms=summary.get("ms"), total_ms=last("result")["ms"],
                **delivery(grouped["capture"], frames))


def row(label, commit, directory):
    require(re.fullmatch(r"[a-zA-Z0-9_-]{1,24}", label) and re.fullmatch(r"[0-9a-f]{7,40}", commit),
            "Expected a neutral trial ID and git revision")
    root = Path(directory)
    entry = root / "entry.json"
    raw = entry.read_bytes() if entry.is_file() else None
    with (root/"events.jsonl").open() as stream:
        data = metrics(list(map(json.loads, stream)), json.loads(raw) if raw else None)
    return dict(run=label, revision=commit, **data, export_sha256=hashlib.sha256(raw).hexdigest() if raw else None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", nargs=3, metavar=("LABEL","COMMIT","DIRECTORY"), action="append", required=True)
    args = parser.parse_args()
    rows = [row(*spec) for spec in args.run]
    require(len({r["run"] for r in rows}) == len(rows), "Duplicate labels")
    writer = csv.DictWriter(sys.stdout, fieldnames=list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
