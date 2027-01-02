"""Summarize a private screenshot diagnostic without exporting screens, text or keys."""
import argparse
from collections import Counter, defaultdict
import csv
import json
import math
from pathlib import Path
import re
from statistics import median
import sys


def receipt_kind(flags):
    if not flags or any(type(value) is not bool for value in flags):
        return "other"
    return "posted" if all(flags) else "mixed" if any(flags) else "refused"


def receipt_flow(events):
    """Count outcomes per receipt-bearing unit, never per tool or image."""
    groups = defaultdict(Counter)
    pending, applied = {}, defaultdict(list)
    proposed = retired = False
    row = None
    for e in events:
        kind = e["type"]
        if kind == "closed":
            if applied:
                raise ValueError("Receipt without a matching unit")
            pending.clear()
            proposed = retired = False
            row = None
        elif kind == "tool_result" and e.get("id"):
            pending[e["id"]] = (e.get("result") or {}).get("posted")
        elif kind == "tool.applied":
            if not e.get("unit_id"):
                raise ValueError("Missing receipt unit")
            applied[e["unit_id"]].append(pending.pop(e.get("id"), None))
        elif kind in ("tool_call", "argument.rejected"):
            proposed = True
        elif kind == "tool.retired":
            retired = True
        elif kind == "unit.done":
            flags = applied.pop(e.get("unit_id"), [])
            row = None
            if flags:
                row = groups[receipt_kind(flags)]
                row["receipts"] += len(flags)
                row["units"] += 1
                # Do not call an empty final drain a missed decision.
                row["retired" if retired else "proposed" if proposed else "unmarked"] += 1
            proposed = retired = False
        elif row is not None and kind in ("post", "no_call"):
            if kind == "post":
                action = e["action"]
                row["wait" if action == "WAIT" else "terminal" if action in ("DONE", "FAIL") else "input"] += 1
            else:
                row["no_candidate"] += 1
            row = None
    if applied:
        raise ValueError("Receipt without a matching unit")
    if not groups:
        groups["none"] = Counter()
    fields = ("receipts", "units", "proposed", "retired", "unmarked", "input", "wait", "terminal", "no_candidate")
    return [dict(receipt=key, **{field: counts[field] for field in fields})
            for key, counts in sorted(groups.items())]


def refresh_flow(events):
    """Count progress after a revoked proposal separately from a successful task."""
    mismatch = refusal = offered = submitted = observed = stopped = None
    resumed = None
    for e in events:
        kind, step = e["type"], e.get("step")
        if kind == "pointer.checked" and offered is None:
            mismatch = step if e.get("same") is False else None
        elif kind == "refused" and e.get("status") == "scene_changed":
            refusal = step
        elif kind == "reobserve.offered":
            if offered or step is None or mismatch != step or refusal != step:
                raise ValueError("Unexpected observation renewal")
            offered = e
        elif kind == "reobserve.stopped":
            if not offered or submitted or stopped or step != offered["step"]:
                raise ValueError("Unexpected renewal stop")
            stopped = e
        elif kind == "post" and offered:
            if not observed:
                if submitted or stopped or step != offered["step"] or e["action"] != "WAIT":
                    raise ValueError("Input on a revoked observation")
                submitted = e
            elif not resumed and e["action"] not in ("WAIT", "DONE", "FAIL"):
                if step <= offered["step"]:
                    raise ValueError("Out-of-order renewal input")
                resumed = e
        elif kind == "reobserve.wait":
            if not submitted or observed or submitted["step"] != step:
                raise ValueError("Unexpected renewal confirmation")
            observed = e
    return dict(refresh_offers=int(bool(offered)), refresh_stops=int(bool(stopped)),
                refresh_waits=int(bool(observed)), refresh_resumed=int(bool(resumed)),
                refresh_to_input_ms=resumed["ms"]-offered["ms"] if resumed else None)


def decision_flow(events):
    """Classify missing candidates by direct unit evidence, never elapsed time."""
    totals = Counter()
    responses, applied = {}, defaultdict(list)
    seen, last, proposed = False, None, False
    for e in events:
        kind = e["type"]
        if kind == "closed":
            responses.clear()
            applied.clear()
            seen, last, proposed = False, None, False
        elif kind == "tool_result":
            seen = True
            if e.get("id"):
                responses[e["id"]] = (e.get("result") or {}).get("posted")
        elif kind == "tool.applied" and e.get("unit_id"):
            applied[e["unit_id"]].append(responses.pop(e.get("id"), None))
        elif kind in ("tool_call", "argument.rejected"):
            proposed = True
        elif kind == "unit.done":
            flags = applied.pop(e.get("unit_id"), [])
            # A refusal may share a unit with a posted action. Do not
            # attribute the next decision to one particular receipt.
            if proposed:
                last = "proposal"
            elif not seen and not flags:
                last = "cold"
            else:
                last = receipt_kind(flags)
            proposed = False
        elif kind == "no_call":
            totals[last or "other"] += 1
            last = None
        elif kind == "pointer.checked":
            totals["checked"] += 1
            totals["stale"] += e.get("same") is False
        elif kind == "locator.result":
            totals["located"] += 1
            totals["missing"] += e.get("point") is None
    return {**{"idle_" + name: totals[name] for name in
               ("cold", "posted", "refused", "mixed", "proposal", "other")},
            "view_checks": totals["checked"], "view_mismatches": totals["stale"],
            "locator_replies": totals["located"], "locator_no_point": totals["missing"]}


def finish_feedback(events):
    """Count decision units consuming a conflicting finish, including truncated windows."""
    refused, applied = set(), set()
    history = []
    proposal = False
    for event in events:
        kind = event["type"]
        if kind == "input.rejected" and event.get("name") == "finish" and event.get("reason") == "conflicting_actions":
            refused.add(event["id"])
        elif kind == "tool.applied" and event["id"] in refused:
            refused.remove(event["id"])
            applied.add(event["unit_id"])
        elif kind in ("tool_call", "argument.rejected"):
            proposal = True
        elif kind == "unit.done":
            unit = event.get("unit_id")
            history.append([unit in applied, "proposal" if proposal else "unknown"])
            applied.discard(unit)
            proposal = False
        elif kind == "no_call" and history and history[-1][1] == "unknown":
            history[-1][1] = "idle"
        elif kind == "closed":
            refused.clear()
            applied.clear()
            proposal = False
            history.append([False, "unknown"])
    # Require the driver's explicit no_call marker. Empty drain units,
    # shortened decision budgets and context switches are not silence.
    counts = Counter()
    for i, (received, _) in enumerate(history):
        if received:
            counts["units"] += 1
            for _, state in history[i:i+3]:
                if state != "idle":
                    counts[state] += 1
                    break
            else:
                counts["idle" if i+3 <= len(history) else "unknown"] += 1
    return dict(finish_conflict_units=counts["units"], finish_next_proposal=counts["proposal"],
                finish_three_idle=counts["idle"], finish_incomplete=counts["unknown"])


def batch_evidence(events):
    """Trace waits with unexecuted input proposals, without retaining arguments."""
    inputs = {"key", "pointer", "type", "scroll", "click", "double_click", "right_click", "move", "drag_to"}
    units, posts, pending, calls = [], [], {}, []
    current = None
    dropped = 0
    for event in events:
        kind = event["type"]
        if kind == "tool_call":
            call = [event["name"], False]
            calls.append(call)
            pending[event["id"]] = call
        elif kind == "unit.done":
            current = len(units)
            units.append(calls)
            calls = []
        elif kind == "tool_result":
            item = pending.pop(event.get("id"), None)
            result = event.get("result") or {}
            if (item and result.get("status") in {"one_action_per_step", "wait_must_be_alone_reassess_next_screen"}
                    and result.get("posted") is False):
                item[1] = True
                dropped += 1
        elif kind == "post":
            if current is None:
                raise ValueError("Post without a decision unit")
            posts.append((current, event["action"]))
            current = None
        elif kind == "closed":
            pending.clear()
            calls, current = [], None
            units.append([])  # Do not join the last unit to the next session.

    counts = Counter()
    for i, (index, action) in enumerate(posts):
        if action != "WAIT" or not any(name in inputs and refused for name, refused in units[index]):
            continue
        counts["total"] += 1
        proposed = index + 1 < len(units) and any(name in inputs for name, _ in units[index + 1])
        counts["proposed"] += proposed
        following = posts[i + 1][1] if i + 1 < len(posts) else None
        if following == "WAIT":
            counts["wait"] += 1
            counts["proposed_but_wait"] += proposed
        elif following in {"DONE", "FAIL", None}:
            counts["stop"] += 1
        else:
            counts["input"] += 1
    return dict(single_step_refusals=dropped, waits_with_input=counts["total"],
                next_unit_proposed_input=counts["proposed"], next_post_input=counts["input"],
                next_post_wait=counts["wait"], next_post_stop_or_none=counts["stop"],
                next_unit_input_then_wait=counts["proposed_but_wait"])


def handoff_evidence(events):
    """Count review opportunities. Historical runs did not record requested destinations."""
    actions, pending = [], None
    longer = displaced = blocked = 0
    enabled = False
    for event in events:
        kind = event["type"]
        if kind == "post":
            pending = event["action"]
        elif kind == "stepped":
            actions.append(pending)
            pending = None
        elif kind == "focus.read":
            if pending is not None or event["step"] != len(actions):
                raise ValueError("Unmatched focus review")
            longer += len(actions) > 5
            displaced += "TYPING" in actions[:-5] and "TYPING" not in actions[-5:]
        elif kind == "focus.intent_changed":
            blocked += 1
        elif kind == "result":
            enabled = event["profile"].get("stepHistory") is True
    return dict(reviews_beyond_recent=longer, reviews_without_prior_typing_label=displaced,
                redirects_blocked=blocked if enabled else None)


def phase_times(by, result):
    # The client and operator have independent monotonic clocks. Never
    # subtract a timestamp from one machine from a timestamp on the other.
    phases = result.get("operator_ms", {})
    expected = {"setup", "interaction", "cleanup"}
    if result["status"] == "evaluated" or "timeout_check" in result:
        expected.update(("settlement", "evaluation"))
    if "operator_ms" in result and (not isinstance(phases, dict) or set(phases) != expected or
                                    any(type(v) is not int or v < 0 for v in phases.values())):
        raise ValueError("Invalid operator phase measurements")
    times = {"operator_" + key + "_ms": phases.get(key) for key in
             ("setup", "interaction", "settlement", "evaluation", "cleanup")}
    desktop = by["desktop"][0].get("ms") if by["desktop"] else None
    closed = by["closed"][-1].get("ms") if by["closed"] else None
    if closed is not None and desktop is not None and not desktop <= closed <= result["ms"]:
        raise ValueError("Out of order actor clock")
    times["desktop_to_closed_ms"] = closed - desktop if closed is not None and desktop is not None else None
    times["closed_to_result_ms"] = result["ms"] - closed if closed is not None else None
    return times


def typing_evidence(sequence, result):
    """Bind writer checks to the next post in log order, even on equal millisecond timestamps."""
    pending = None
    withheld = checks = posted = 0
    for event in sequence:
        if event["type"] == "typing.checked":
            checks += 1
            status = event.get("status")
            if (pending or withheld or type(event.get("step")) is not int or event["step"] != posted
                    or status not in ("matched", "view_limit", "scene_changed")):
                raise ValueError("Invalid typing check")
            if status == "matched":
                pending = event
            else:
                withheld += 1
        else:
            if (withheld or bool(pending) != (event["action"] == "TYPING")
                    or (pending and pending["step"] != event["step"])):
                raise ValueError("Unmatched typing check")
            pending = None
            posted += 1
    if result["status"] != "error" and (pending or (withheld and (
            result["status"] != "timeout" or result["reward"] != 0))):
        raise ValueError("Invalid typing outcome")
    return dict(typing_checks=checks, typing_withheld=withheld)


def stop_evidence(events):
    """Inspect decision markers, excluding proposals retired during drain."""
    tail = []
    extension = None
    submitted = False
    for e in events:
        kind = e["type"]
        if kind == "post":
            if extension and extension.get("step") == e["step"]:
                if extension.get("same") is not True or submitted:
                    raise ValueError("Invalid follow-up post")
                submitted = True
            tail.clear()
        elif kind == "decision.followup":
            if extension or type(e.get("same")) is not bool:
                raise ValueError("Invalid follow-up budget")
            extension = e
            tail.append("fresh_check" if e["same"] else "view_mismatch")
        elif kind == "typing.checked" and e.get("status") in ("scene_changed", "view_limit"):
            tail.append("typing_" + e["status"])
        elif kind == "refused":
            reason = e.get("status")
            # Fixed categories only. Never export argument values or messages.
            if reason in ("pointer_requires_kind_and_point", "use_one_normalized_x_y_point",
                          "pointer_requires_kind_and_target", "describe_one_visible_target"):
                tail.append("pointer_format")
            elif reason in ("modifier_only_send_complete_shortcut_in_one_key_call",
                            "unsupported_key_choose_another_control"):
                tail.append("key_format")
            elif reason in ("scene_changed", "target_unconfirmed", "locator_unavailable",
                            "repeated_without_change", "duplicate_input_check_focus", "focus_unclear_refocus"):
                tail.append(reason)
            else:
                tail.append("other_refusal")
        elif kind in ("idle.review", "no_call", "focus.read", "decision.unsettled",
                      "outcome.read", "followup.exhausted", "decision.limit", "reobserve.stopped"):
            tail.append(kind)
    ending = tail[-1] if tail else "no_marker"
    if tail[-2:] == ["idle.review", "no_call"]:
        ending = "reminder_at_close"
    elif ending == "no_call" and set(tail) <= {"no_call", "idle.review"}:
        ending = "idle_only"
    return dict(stop_marker=ending, followup_checked=int(extension is not None),
                followup_matched=int(bool(extension and extension["same"])),
                followup_posted=int(submitted))


def key_evidence(posts, steps, effects, measured):
    """Visible effects for any run, key identity comparisons only if instrumented."""
    longest = streak = changed = unchanged = 0
    for post, step in zip(posts, steps):
        plain = post["action"] == "PRESS"
        flat = plain and step.get("changed") is False
        changed += plain and step.get("changed") is True
        unchanged += flat
        streak = streak + 1 if flat else 0
        longest = max(longest, streak)
    presses = sum(p["action"] == "PRESS" for p in posts)
    if measured and (len(effects) != changed + unchanged or
                     sum(e["unchanged"] is True for e in effects) != unchanged):
        raise ValueError("Incomplete key observations")
    return dict(presses=presses, press_changed=changed, press_unchanged=unchanged,
                press_unknown=presses-changed-unchanged, longest_flat_press_run=longest,
                adjacent_same=sum(e["relation"] == "same" for e in effects) if measured else None,
                adjacent_different=sum(e["relation"] == "different" for e in effects) if measured else None,
                eligible_reviews=sum(e["review"] is True for e in effects) if measured else None,
                key_prompts=sum(e["prompt"] is True for e in effects) if measured else None)


def summarize(events, flow=False, stops=False, batches=False, keys=False):
    if flow or stops or batches:
        events = list(events)
    by = defaultdict(list)
    batch, pending, writer = [], {}, []
    early = overtaking = multi = 0
    for event in events:
        kind, call = event["type"], event.get("id")
        by[kind].append(event)
        if kind in ("typing.checked", "post"):
            writer.append(event)
        if kind in {"tool_call", "argument.rejected"} and call:
            batch.append(call)
            pending[call] = None
        elif kind == "unit.done":
            multi += len(batch) > 1
            batch.clear()
        elif kind == "tool_result" and call in pending:
            early += call in batch
            overtaking += next(iter(pending)) != call
            del pending[call]
        elif kind == "closed":
            batch.clear()
            pending.clear()
    if len(by["boot"]) != 1 or len(by["result"]) != 1:
        raise ValueError("Expected a single completed trial")
    result = by["result"][0]
    posts, steps = by["post"], by["stepped"]
    if result["status"] not in {"error", "evaluated", "timeout"} or result["profile"]["screenshotPolicy"] not in (
            "baseline", "slots", "focus", "bound"):
        raise ValueError("Unknown result")
    if result["status"] != "error" and (len(posts) != len(steps) or len(steps) != result["steps"]):
        raise ValueError("Unconfirmed action count")
    gaps, inputs, changes = [], [], []
    controls = {"WAIT", "DONE", "FAIL"}
    for i, (post, step) in enumerate(zip(posts, steps)):
        if post["step"] != i or step["step"] != i+1 or step["ms"] < post["ms"]:
            raise ValueError("Unmatched environment step")
        if post["action"] not in controls:
            inputs.append(post)
            if step.get("changed") is True:
                changes.append(step)
    for i, (post, step) in enumerate(zip(posts[1:], steps), 1):
        if post["step"] != i or step["step"] != i or post["ms"] < step["ms"]:
            raise ValueError("Out-of-order action")
        gaps.append(post["ms"] - step["ms"])
    shortcuts = Counter(p["shortcut"] for p in posts if p.get("shortcut"))
    closed = by["closed"] + by["inspect.closed"]
    def elapsed(items):
        if not items or not by["desktop"]:
            return None
        return items[0]["ms"] - by["desktop"][0]["ms"]

    last = result["steps"]
    timed_out = result["status"] == "timeout"
    evidence = stop_evidence(events) if stops else {}
    if flow:
        # Keep one CSV schema when comparing old and new revisions.
        evidence.update(typing_checks=None, typing_withheld=None, focus_deferred=None,
                        focus_abstentions=None, focus_unavailable=None)
    if by["boot"][0].get("checkTyping") is True:
        audit = typing_evidence(writer, result)
        if flow:
            evidence.update(audit, focus_deferred=len(by["focus.deferred"]),
                            focus_abstentions=sum(e.get("role") == "none" for e in by["focus.read"]),
                            focus_unavailable=sum(e.get("role") == "unavailable" for e in by["focus.read"]))
    elif by["typing.checked"]:
        raise ValueError("Unexpected typing evidence")
    if stops and not timed_out:
        evidence["stop_marker"] = None
    return dict(
        policy=result["profile"]["screenshotPolicy"], status=result["status"],
        reward=float(result["reward"]), steps=int(result["steps"]),
        proposals=len(by["tool_call"]), applied=len(by["tool.applied"]), retired=len(by["tool.retired"]),
        multi_call_units=multi, results=len(by["tool_result"]), early_results=early, overtaking_results=overtaking,
        inspections=len(by["focus.read"]), inspection_receipts=len(by["inspect.tool.applied"]),
        refusals=len(by["refused"]), refused_repeats=sum(
            r["status"] == "repeated_without_change" for r in by["refused"]),
        idle_reviews=len(by["idle.review"]), typing_posts=sum(p["action"] == "TYPING" for p in posts),
        finish_reviews=len(by["finish.review"]), wait_reviews=len(by["wait.review"]),
        top_combo_posts=max(shortcuts.values(), default=0) if by["desktop"] and by["desktop"][0].get("audit") else None,
        screen_changes=sum(s.get("changed") is True for s in steps),
        waits=sum(p["action"] == "WAIT" for p in posts),
        terminal_posts=sum(p["action"] in {"DONE", "FAIL"} for p in posts),
        input_steps=len(inputs), changed_input_steps=len(changes),
        no_candidate=len(by["no_call"]), malformed=len(by["argument.rejected"]),
        pointer_kind_refusals=sum(r["status"] == "pointer_requires_kind_and_point" for r in by["refused"]),
        final_no_candidate=sum(r.get("step") == last for r in by["no_call"]) if timed_out else None,
        final_refusals=sum(r.get("step") == last for r in by["refused"]) if timed_out else None,
        desktop_to_first_post_ms=elapsed(posts), desktop_to_first_input_ms=elapsed(inputs),
        desktop_to_changed_input_obs_ms=elapsed(changes),
        next_post_p50_ms=median(gaps) if gaps else None,
        next_post_p95_ms=sorted(gaps)[math.ceil(.95 * len(gaps))-1] if gaps else None,
        elapsed_ms=int(result["ms"]), output_packets=sum(c["output_packets"] for c in closed) if closed else None,
        actor_contexts=len(by["closed"]), read_contexts=len(by["inspect.closed"]),
        **(handoff_evidence(events) if flow else {}),
        **(decision_flow(events) if flow else {}),
        **(refresh_flow(events) if flow else {}),
        **(batch_evidence(events) if batches else {}),
        **(finish_feedback(events) if batches else {}),
        **(key_evidence(posts, steps, by["key.effect"], "reviewKeys" in result["profile"] and
                       result["profile"]["screenshotPolicy"] == "bound" and result["status"] != "error")
           if keys else {}),
        **evidence,
        **(phase_times(by, result) if flow else {}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--flow", action="store_true", help="Include unit-level receipt and pointer diagnostics")
    parser.add_argument("--stops", action="store_true", help="Include final decision markers and follow-up checks")
    parser.add_argument("--batches", action="store_true", help="Track input proposals refused alongside a wait")
    parser.add_argument("--keys", action="store_true", help="Separate flat key runs from observed repetitions")
    parser.add_argument("--receipts", action="store_true", help="Report per-unit transitions instead of trial totals")
    parser.add_argument("--run", nargs=3, action="append", required=True, metavar=("LABEL", "REVISION", "DIR"))
    writer = None
    args = parser.parse_args()
    if args.receipts and (args.flow or args.stops or args.batches or args.keys):
        parser.error("Use --receipts separately from the trial summary")
    for label, revision, folder in args.run:
        if not re.fullmatch("[a-z][a-z0-9-]{0,35}", label) or not re.fullmatch("[0-9a-f]{7,40}", revision):
            parser.error("Use a neutral label and Git revision")
        with (Path(folder) / "events.jsonl").open() as f:
            events = map(json.loads, f)
            if args.receipts:
                complete = list(events)
                summarize(complete)
                rows = receipt_flow(complete)
            else:
                rows = [summarize(events, args.flow, args.stops, args.batches, args.keys)]
        for row in rows:
            data = dict(trial=label, revision=revision, **row)
            if writer is None:
                writer = csv.DictWriter(sys.stdout, fieldnames=list(data), lineterminator="\n")
                writer.writeheader()
            writer.writerow(data)


if __name__ == "__main__":
    main()
