"""Post-run audit. Never import this module in the real-time actor."""
import argparse
from bisect import bisect_right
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


def source_clock(images, audio, captures, frames):
    """Same-host completion times only. Never infer microphone or rendering latency."""
    def times(rows, key, name):
        values = [r[name] for r in rows]
        require(all(r[key] == i for i, r in enumerate(rows))
                and all(type(n) is int and n >= 0 for n in values)
                and values == sorted(values), "Invalid source clock")
        return values
    ready = times(images, "serial", "ready_us")
    read = times(audio, "index", "read_us")
    deltas = []
    if images or audio:
        serials = {e["id"]: e["serial"] for e in captures}
        for frame in frames:
            idx, seq = frame["index"], serials.get(frame["capture_id"])
            require(type(seq) is int and 0 <= seq < len(ready) and 0 <= idx < len(read),
                    "Missing source clock binding")
            deltas.append((read[idx]-ready[seq])/1000)
    p50, p95 = quantiles(deltas)
    intervals = [(b-a)/1000 for a, b in zip(read, read[1:])]
    return dict(source_slots=len(deltas), read_minus_image_p50_ms=p50, read_minus_image_p95_ms=p95,
                audio_slot_max_ms=max(intervals, default=None))


def source_intervals(events):
    """Join successive browser reads to confirmed posts by serial, never wall clock."""
    images, requests, posts = [], {}, collections.defaultdict(list)
    for e in events:
        if e["type"] == "source.image":
            images.append(e)
        elif e["type"] == "input.request":
            require(e["seq"] not in requests, "Repeated request")
            requests[e["seq"]] = e
        elif e["type"] == "input.posted":
            req = requests.pop(e["seq"], None)
            require(req and req["id"] == e["id"] and req["action"] in
                    ("move", "drag", "type", "key", "click", "hold", "release"), "Unbound post")
            serial = e.get("through")
            require(type(serial) is int and 0 <= serial < len(images), "Missing post serial")
            posts[serial].append(req["action"])
    require(images, "No source timestamps")
    source_clock(images, [], [], [])
    counts = collections.defaultdict(list)
    for i, (a, b) in enumerate(zip(images, images[1:])):
        actions = posts.get(i, [])
        key = "no_post" if not actions else actions[0] if len(actions) == 1 else "multiple"
        counts[key].append((b["ready_us"] - a["ready_us"]) / 1000)
    # A terminal post without a successor image has no measurable span.
    tail = posts.get(len(images)-1, [])
    if tail:
        counts["open"] = []
    for key, spans in sorted(counts.items()):
        p50, p95 = quantiles(spans)
        yield dict(group=key, intervals=len(spans), at_least_300_ms=sum(d >= 300 for d in spans),
                   median_ms=p50, p95_ms=p95, trailing_posts=len(tail) if key == "open" else 0)


def continuation(calls, posts, anchors, closed):
    """One window per qualifying receipt unit, including single-post tails."""
    positions = [call[0] for call in calls.values()]
    keys = list(calls)
    same = later = posted = quiet = short = 0
    for unit, (offset, epoch) in anchors.items():
        at = bisect_right(positions, offset)
        sent = proposed = False
        while at < len(keys):
            key = keys[at]
            index, current, _, generation, _ = calls[key]
            if generation != epoch or current > unit + 3:
                break
            if not proposed:
                same += current == unit
                later += current > unit
                proposed = True
            if key in posts and index < posts[key][0] and posts[key][2] == epoch:
                sent = True
                break
            at += 1
        posted += sent
        if not proposed:
            if closed.get(unit + 3) == epoch:
                quiet += 1
            else:
                short += 1
    return dict(ack_units=len(anchors), next_call_same=same, next_call_later=later,
                next_call_posted=posted, no_call_three=quiet, cut_short=short)


def followups(events):
    """Adjacent confirmed inputs. Never credit a proposal already in the queue."""
    calls, posts, source, slots, reviews = {}, {}, {}, {}, {}
    order, fresh, closed = {}, {}, {}
    results, received, consumed, applied = {}, set(), set(), {}
    positive, negative = {}, {}
    session = None
    ready = explicit = False
    unit = accepted = epoch = 0
    stack = 0
    for i, e in enumerate(events):
        t, key = e["type"], e.get("id")
        if t == "trial":
            stack = e.get("hz", 0) * e.get("unit_ms", 0) // 1000
        if t == "wire" and e.get("session_id"):
            session = session or e["session_id"]
            require(session == e["session_id"], "Mixed model sessions")
        if t == "ready":
            require(not ready, "Multiple ready events")
            ready = True
            explicit = e.get("receipts") is True
        if t in ("rtc.gap", "rtc.backpressure", "revoked", "operator.cutoff", "input.end") or (
                t == "wire" and e.get("kind") == "response.done" and e.get("status") == "cancelled"):
            epoch += 1
        if t == "capture":
            source[key] = e
            order[key] = i
        if t == "frame" and not e.get("retired") and e.get("app") != "Mask":
            slots.setdefault(e["capture_id"], (e["index"], i))
            if not e.get("held") and e["capture_id"] in order:
                fresh[e["index"]] = (order[e["capture_id"]], i)
        if t == "image.accepted":
            require(e["index"] == accepted, "Missing image receipt")
            accepted += 1
        if t == "unit.done":
            closed[unit] = epoch
            unit += 1
        if t == "tool_call":
            require(key not in calls, "Duplicate call")
            calls[key] = (i, unit, min(accepted, (unit+1)*stack), epoch, e["ms"])
        if t == "input.posted":
            require(key not in posts, "Duplicate post")
            posts[key] = (i, e.get("through"), epoch)
        if t == "tool_result":
            posted = e["result"].get("posted")
            if type(posted) is bool and posted == (key in posts):
                results[key] = posted
        if t == "tool.received" and key in results:
            received.add(key)
        if t == "tool.applied" and session and explicit and key in received and e.get("unit_id") == f"unit_{unit}":
            require(key not in consumed, "Duplicate consumption")
            consumed.add(key)
            if results[key]:
                applied[key] = (i, unit, e["ms"], epoch)
                if key in calls and calls[key][0] < posts[key][0] and calls[key][3] == posts[key][2] == epoch:
                    positive[unit] = (i, epoch)
            elif key in calls and calls[key][3] == epoch:
                negative[unit] = (i, epoch)
        if t == "input.review" and e.get("changed") is True and key in posts:
            # Cross-check the host's before/after hashes and the actual slot
            # carrying the changed image. An earlier unchanged slot is insufficient.
            before, end = source.get(e.get("from")), source.get(e.get("to"))
            offset, through, issued = posts[key]
            slot, pos = slots.get(e.get("to"), (-1, -1))
            if (before and end and through is not None and offset < pos < i and issued == epoch
                    and before["epoch"] == end["epoch"] and before["stamp"] != end["stamp"]
                    and before["serial"] <= through < end["serial"]):
                reviews[key] = (slot, epoch, i)
    pairs = max(0, len(posts)-1)
    early = interrupted = new_capture = observed = visible = 0
    delays, later_delays = [], []
    later_with_capture = 0
    # The explicit receipt may arrive even later than the following post.
    for previous, key in zip(posts, list(posts)[1:]):
        ack = applied.get(previous)
        if not ack or key not in calls or previous not in calls:
            continue
        proposed, current, limit, generation, ms = calls[key]
        require(calls[previous][0] < posts[previous][0] and proposed < posts[key][0], "Post before proposal")
        if proposed <= ack[0] or current < ack[1]:
            early += 1
            continue
        if not (calls[previous][3] == posts[previous][2] == ack[3] == generation == posts[key][2]):
            interrupted += 1
            continue
        require(ms >= ack[2], "Negative receipt interval")
        delays.append(ms - ack[2])
        # The result review may already precede the explicit ACK. Separately
        # require a new, non-held source report between ACK and next call.
        captured = any(ack[0] < fresh[j][0] < fresh[j][1] < proposed
                       for j in range(ack[1]*stack, limit) if j in fresh)
        new_capture += captured
        # A reply and a proposal can be delivered together. Event order
        # alone does not establish another inference step or use of the reply.
        if current > ack[1]:
            later_delays.append(ms - ack[2])
            later_with_capture += captured
        if previous in reviews:
            slot, gen, checked = reviews[previous]
            if checked < proposed and slot < limit and gen == generation == posts[key][2]:
                observed += 1
                visible += key in reviews
    p50, p95 = quantiles(delays)
    later_p50, later_p95 = quantiles(later_delays)
    after = len(delays)
    if not any(through is not None for _, through, _ in posts.values()):
        observed = visible = None
    # Mixed units are counted once, using the last qualifying positive ACK.
    denied = {u: v for u, v in negative.items() if u not in positive}
    refused = continuation(calls, posts, denied, closed)
    return dict(adjacent=pairs, pre_ack=early, interrupted_pair=interrupted, post_ack=after,
                same_unit=after-len(later_delays), later_unit=len(later_delays),
                later_with_capture=later_with_capture,
                later_p50_ms=later_p50, later_p95_ms=later_p95,
                unconfirmed_pair=pairs-early-after-interrupted, capture_after_ack=new_capture,
                prior_change_in_view=observed, two_changes=visible,
                ack_to_call_p50_ms=p50, ack_to_call_p95_ms=p95,
                **continuation(calls, posts, positive, closed),
                **{"denied_" + key: value for key, value in refused.items()})


def receipt_order(events):
    """Adjacent descents in proposal rank. Preserve gaps and ignore wall-clock ties."""
    calls, sent, consumed = {}, {}, {}
    latencies = []
    def descents(ledger):
        ranks = [calls[key][0] for key in ledger if key in calls]
        return sum(a > b for a, b in zip(ranks, ranks[1:]))
    repeats = reviews = 0
    for event in events:
        kind, key = event["type"], event.get("id")
        if kind == "tool_call":
            require(key not in calls and key not in sent and key not in consumed, "Invalid proposal order")
            calls[key] = (len(calls), event["ms"])
        if kind == "tool_result":
            require(key not in sent, "Duplicate result")
            sent[key] = True
            outcome = event["result"]
            if outcome.get("posted") is False and outcome.get("status") == "repeated_without_change":
                repeats += 1
                reviews += int(outcome.get("review") == "check_goal")
            if key in calls:
                elapsed = event["ms"] - calls[key][1]
                require(elapsed >= 0, "Negative result interval")
                latencies.append(elapsed)
        if kind == "tool.applied":
            require(key not in consumed, "Duplicate consumption")
            consumed[key] = True
    p50, p95 = quantiles(latencies)
    return dict(ranked_results=len(latencies), unranked_results=len(sent)-len(latencies),
                ranked_applied=len(calls.keys() & consumed.keys()), result_descents=descents(sent),
                applied_descents=descents(consumed), reply_p50_ms=p50, reply_p95_ms=p95,
                no_effect_refusals=repeats, no_effect_reviews=reviews)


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
                **delivery(grouped["capture"], frames), **followups(events), **receipt_order(events),
                **source_clock(grouped["source.image"], grouped["source.pcm"], grouped["capture"], frames))


def row(label, commit, directory, *, intervals=False):
    require(re.fullmatch(r"[a-zA-Z0-9_-]{1,24}", label) and re.fullmatch(r"[0-9a-f]{7,40}", commit),
            "Expected a neutral trial ID and git revision")
    root = Path(directory)
    entry = root / "entry.json"
    raw = entry.read_bytes() if entry.is_file() else None
    with (root/"events.jsonl").open() as stream:
        events = list(map(json.loads, stream))
    data = metrics(events, json.loads(raw) if raw else None)
    if intervals:
        return [dict(run=label, revision=commit, task=data["task"], **part) for part in source_intervals(events)]
    return dict(run=label, revision=commit, **data, export_sha256=hashlib.sha256(raw).hexdigest() if raw else None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--intervals", action="store_true", help="Group browser read intervals by posted action")
    parser.add_argument("--run", nargs=3, metavar=("LABEL","COMMIT","DIRECTORY"), action="append", required=True)
    args = parser.parse_args()
    require(len({spec[0] for spec in args.run}) == len(args.run), "Duplicate labels")
    rows = ([item for spec in args.run for item in row(*spec, intervals=True)] if args.intervals
            else [row(*spec) for spec in args.run])
    require(rows, "No intervals")
    writer = csv.DictWriter(sys.stdout, fieldnames=list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
