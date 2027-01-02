#!/usr/bin/env python3
"""Score smoke-computer run directories without starting the apps or model.

The input event starts the media clock. streamRTC schedules WAV sample zero
after 1000 ms of silence. Speech offsets are estimates on that clock, not
microphone timestamps. AX readback does not establish disk persistence.
"""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
from statistics import mean

UNKNOWN = "unknown"
MODEL = "MiniCPM-o-5_5"


def counter_delta(path):
    # Legacy bridge totals are interval observations, not per-run attribution.
    values = []
    for suffix in (".before", ".after"):
        try:
            text = path.with_name(path.name + suffix).read_text().strip()
        except OSError:
            return UNKNOWN
        match = re.fullmatch(r"M4\s+(\d+)\s+\d+\s+0", text)
        if not match:
            return UNKNOWN
        values.append(int(match[1]))
    return values[1] - values[0] if values[1] >= values[0] else UNKNOWN


def fixture(path, browser, replace=False):
    expected = {}
    if not replace:
        folder = path / "Inbox"
        if folder.is_symlink() or not folder.is_dir():
            return {}
        files = [p for p in folder.iterdir() if not p.name.startswith(".")]
        if len(files) != 1 or files[0].is_symlink() or not files[0].is_file():
            return {}
        expected["inbox"] = files[0].name
    if browser:
        page = path / "Source.html"
        if page.is_symlink() or not page.is_file():
            return {}
        labels = re.findall(r"<p>([^<>]+)</p>", page.read_text())
        if len(labels) != 1:
            return {}
        expected["page"] = labels[0]
    return expected


def outcome(events, row, path):
    by_type = defaultdict(list)
    for event in events:
        by_type[event["type"]].append(event)
    def last(kind):
        return (by_type[kind] or [{}])[-1]

    start, result, done = last("input"), last("result"), last("computer.done")
    is_model = bool(start or done or by_type["tool_call"] or result.get("model"))
    replay = not is_model and result.get("model", UNKNOWN) is None
    browser = (path / "Source.html").is_file() or result.get("browser") is True
    excerpt = result.get("excerpt") is True or bool(by_type["fixture.excerpt"])
    replace = result.get("replace") is True or bool(by_type["fixture.replace"])
    group = result.get("group", done.get("group", start.get("group", "solo" if start.get("m4") is False else UNKNOWN)))
    if not isinstance(group, str):
        raise ValueError("invalid experiment group")
    row.update(mode="model" if is_model else "scripted" if replay else UNKNOWN,
               group=group if is_model else "offline" if replay else UNKNOWN,
               task="safari-textedit-replace" if replace and browser else "textedit-replace" if replace else
                    "finder-excerpt" if excerpt else "finder-safari-textedit" if browser else "finder-textedit",
               model=start.get("model", result.get("model")), elapsed_ms=events[-1]["ms"])
    attempts = by_type["attempt.start"]
    row.update(attempts=len(attempts) or 1, retries=len(by_type["recovery"]),
               first_stop=(by_type["computer.done"] or [{}])[0].get("reason"),
               resource_scope="node_host_only", host_cpu_us=result.get("host_cpu_us"),
               host_max_rss_kib=result.get("host_max_rss_kib"))
    schedule = by_type["scheduler"]
    row["deferred"] = sum(e["state"] == "deferred" for e in schedule)
    latest = None
    stale = 0
    for e in events:
        if e["type"] == "attempt.start":
            latest = (e["task_id"], e["revision"])
        elif e["type"] == "scheduler" and e["state"] == "dispatch" and latest != (e["task_id"], e["revision"]):
            stale += 1
    row["stale_dispatches"] = stale if schedule else UNKNOWN
    count = result.get("plannerRequests", done.get("plannerRequests"))
    if by_type["computer.done"] and all(type(e.get("plannerRequests")) is int for e in by_type["computer.done"]):
        count = sum(e["plannerRequests"] for e in by_type["computer.done"])
    if group.startswith("octopus-"):
        # Count starts as well as completed attempts. The reviewer may be
        # interrupted between the old session and the next input.
        requests = by_type["planner.request"]
        row["planner_requests"] = len(requests)
        row["planner_submissions"] = len(by_type["planner.submitted"])
        row["planner_outcomes"] = Counter(e["outcome"] for e in by_type["planner.result"])
        if all(e["model"] == group.removeprefix("octopus-") for e in requests) and (
                type(count) is not int or len(requests) >= count):
            row.update(m4_requests=sum(e["model"] == "minimax-m4" for e in requests),
                       m4_evidence="planner.request")
        else:
            row.update(m4_requests=UNKNOWN, m4_evidence=UNKNOWN, planner_requests=UNKNOWN)
    elif type(count) is int and count >= 0:
        row.update(m4_requests=count, m4_evidence="plannerRequests")
    elif group == "local-m4":
        # A legacy bridge cannot measure requests sent directly to a planner.
        row.update(m4_requests=UNKNOWN, m4_evidence=UNKNOWN)
    plugins = {e["plugin"] for e in by_type["pi.dispatch"]}
    # Dispatch logs establish use, not installation outside this session.
    row.update(plugins=sorted(plugins), app_plugin_used=bool(plugins - {"computer"}) if plugins else UNKNOWN,
               app_plugin_installed=UNKNOWN, rejected_actions=len(by_type["computer.rejected"]))

    expected = fixture(path, browser, replace)
    text = " ".join(expected.values())
    if replace:
        before = path / "Before.txt"
        if (browser and not expected.get("page")) or excerpt or before.is_symlink() or not before.is_file():
            raise ValueError("invalid replacement fixture")
        original = before.read_text()
        find, replacement = ("待填写", expected["page"]) if browser else ("待确认", "已确认")
        if original.count(find) != 1:
            raise ValueError("ambiguous replacement fixture")
        expected["draft"] = original
        text = original.replace(find, replacement)
    if excerpt and expected:
        source = path / "Inbox" / expected["inbox"]
        content = source.read_text()
        codes = re.findall(r"^领取码：([0-9]{6})$", content, re.M)
        if len(codes) != 1:
            raise ValueError("invalid excerpt fixture")
        text = codes[0]
        expected["source"] = content
    # TextEdit may autosave after the session closes. This separate, later
    # sample cannot substitute for the in-session verification or time a save.
    draft = path / "Draft.txt"
    row["disk_match_at_scoring"] = UNKNOWN
    if expected and not draft.is_symlink() and draft.is_file():
        row["disk_match_at_scoring"] = (draft.stat().st_size == len(text.encode("utf-8"))
                                        and draft.read_bytes() == text.encode("utf-8"))
    observed, calls, replies = set(), {}, {}
    write_ok = False
    edit_id = None
    recovered = False
    failed = False
    dispatched = {e["id"]: e["name"] for e in by_type["pi.dispatch"] if e["plugin"] == "computer"}
    for e in events:
        if e["type"] == "tool_call":
            if e["id"] in calls:
                raise ValueError("duplicate call")
            calls[e["id"]] = e
        elif e["type"] == "tool_result" and e["id"] in calls:
            if e["id"] in replies:
                raise ValueError("duplicate receipt")
            replies[e["id"]] = e
            call, reply = calls[e["id"]], e["result"]
            if reply.get("ok") is not True:
                failed = True
                continue
            if failed:
                recovered = True
            target = reply.get("target")
            values = [v.get("text") for v in reply.get("elements", [])]
            if target in expected and expected[target] in values and dispatched.get(e["id"]) == call["name"]:
                observed.add(target)
                if replace and target == "draft" and reply.get("front") and call["name"] in ("focus", "observe", "readback"):
                    edit_id = next((v["id"] for v in reply["elements"]
                                    if v.get("text") == original and v.get("replaceable")), None)
            if replace and call["name"] == "replace" and target == "draft":
                args = call["args"]
                write_ok = (observed == set(expected) and edit_id is not None and args.get("id") == edit_id
                            and args.get("target") == "draft" and args.get("find") == find
                            and args.get("text") == replacement and text in values
                            and dispatched.get(e["id"]) == "replace" and reply.get("front") is True)
            if not replace and call["name"] == "type" and target == "draft":
                write_ok = (bool(expected) and observed == set(expected)
                            and dispatched.get(e["id"]) == "type" and call["args"].get("target") == target
                            and call["args"].get("text") == text and text in values
                            and reply.get("front") is True)

    successes = [e for e in replies.values() if e["result"].get("ok") is True]
    row.update(calls=len(calls), failed_calls=len(replies)-len(successes),
               unanswered_calls=len(calls)-len(replies), successful_calls=len(successes),
               observed_sources=sorted(observed))
    if start:
        t0 = start["ms"]
        row.update(input_ms=t0, scheduled_speech_ms=t0+1000)
        for label, e in (("first_call", next(iter(calls.values()), None)),
                         ("first_receipt", next(iter(successes), None)), ("result", result)):
            if e:
                elapsed = e["ms"]-t0
                row["input_to_"+label+"_ms"] = elapsed
                row["speech_to_"+label+"_ms"] = elapsed-1000
                row["end_to_"+label+"_ms"] = round(elapsed-1000-start["duration_ms"], 2)

    writes = [e for e in by_type["action"] if e.get("kind") in ("type", "replace") and e["state"] == "verified"]
    if replace:
        changes = [e for e in by_type["action"] if e["state"] == "submitted"]
        write_ok = write_ok and len(changes) == 1 and changes[0]["kind"] == "replace"
    if start and len(writes) == 1:
        row["end_to_write_ms"] = round(writes[0]["ms"] - start["ms"] - 1000 - start["duration_ms"], 2)
    read = last("receipt")
    row["ax_readback"] = bool(len(writes) == 1 and read.get("name") == "readback"
                              and read.get("target") == "draft" and read.get("front") is True
                              and writes[0]["ms"] <= read["ms"] <= result.get("ms", -1))
    valid = (result.get("verified") is True and result.get("source") == "AX"
             and result.get("harness") == "pi" and plugins == {"computer"}
             and result.get("browser") is browser and row["ax_readback"] and bool(expected))
    if replay:
        valid = valid and result.get("text") == text
    else:
        valid = (valid and write_ok and start.get("model") == result.get("model") == MODEL
                 and done.get("completed") is True and done["stats"]["errors"] == 0)
    finish = row["finish_reason"] = last("computer.finish").get("reason")
    # Keep the first attempt in the denominator even after a successful retry.
    active_events = events
    if len(attempts) > 1:
        active_events = events[events.index(attempts[-1]):]
        valid = (valid and len(attempts) == 2 and len(by_type["recovery"]) == 1
                 and attempts[0]["task_id"] == attempts[1]["task_id"]
                 and attempts[0]["revision"] < attempts[1]["revision"]
                 and not any(e["type"] == "action" and e["state"] == "submitted"
                             for e in events[:events.index(attempts[-1])]))
        finish = row["finish_reason"] = next((e["reason"] for e in reversed(active_events)
                                             if e["type"] == "computer.finish"), None)
    if stale:
        valid = False
    reason = next((e.get("message") for e in reversed(active_events) if e["type"] == "failure"), None)
    reason = reason or last("recovery.blocked").get("reason") or result.get("reason") or ""
    if re.search("timeout|timed out|超时", reason, re.I):
        status = "timeout"
    elif reason == "stopped":
        status = "stopped"
    elif reason:
        status = "failed"
    elif finish in ("loop", "no_progress", "deadline", "call_limit"):
        reason = finish
        status = "timeout" if finish == "deadline" else finish
    elif valid:
        status = "verified"
    elif not finish and done.get("completed") is False and done["stats"].get("errors") == 0:
        # Before explicit timeout reasons, clean incomplete drains were caused
        # by the call cap, the no-progress deadline or the hard time limit.
        status = "call_limit" if done.get("calls", 0) >= 12 else "timeout"
        reason = "inferred from incomplete drain"
    else:
        status = "failed" if result or done else "incomplete"
    row.update(status=status, reason=reason or None,
               first_pass=status == "verified" and len(attempts) <= 1,
               retry_pass=status == "verified" and len(attempts) == 2,
               self_recovered=recovered and status == "verified" and row.get("planner_requests", row["m4_requests"]) == 0,
               recovered_after_error=recovered and status == "verified")


def score(path):
    path = Path(path)
    row = dict(trial=path.name, status="incomplete", mode=UNKNOWN, group=UNKNOWN,
               task=UNKNOWN, m4_requests=UNKNOWN, m4_evidence=UNKNOWN)
    try:
        delta = counter_delta(path)
        if delta != UNKNOWN:
            row.update(m4_requests=delta, bridge_delta=delta, m4_evidence="bridge_interval")
        with (path / "events.jsonl").open() as log:
            events = [json.loads(line) for line in log if line.strip()]
        outcome(events, row, path)
    except (OSError, ValueError, TypeError, IndexError, KeyError, AttributeError) as exc:
        row.update(status="incomplete", reason=type(exc).__name__)
    return row


def summary(rows):
    def aggregate(items):
        statuses = Counter(r["status"] for r in items)
        verified = statuses["verified"]
        timings = {}
        for field in ("input_to_first_call_ms", "input_to_first_receipt_ms", "speech_to_first_call_ms",
                      "speech_to_first_receipt_ms", "end_to_first_call_ms", "end_to_first_receipt_ms",
                      "end_to_write_ms", "end_to_result_ms"):
            values = [r[field] for r in items if field in r
                      and (field not in ("end_to_result_ms", "end_to_write_ms") or r["status"] == "verified")]
            timings[field] = dict(samples=len(values), mean=round(mean(values), 2) if values else None)
        counts = [r["m4_requests"] for r in items if r["m4_requests"] != UNKNOWN]
        delegated = [r.get("planner_requests", r["m4_requests"]) for r in items]
        totals = {field: sum(r.get(field, 0) for r in items)
                  for field in ("calls", "failed_calls", "unanswered_calls", "rejected_actions",
                                "self_recovered", "recovered_after_error", "ax_readback",
                                "first_pass", "retry_pass", "retries", "deferred")}
        return dict(trials=len(items), statuses=statuses, verified=verified,
                    success_rate=verified/len(items), timings=timings, **totals,
                    disk_matches=sum(r.get("disk_match_at_scoring") is True for r in items),
                    m4_requests=sum(counts) if len(counts) == len(items) else UNKNOWN,
                    m4_unknown=len(items)-len(counts),
                    planner_requests=sum(delegated) if UNKNOWN not in delegated else UNKNOWN,
                    delegated_trials=sum(n != UNKNOWN and n > 0 for n in delegated))
    groups = defaultdict(list)
    for r in rows:
        groups[(r["mode"], r["group"], r["task"])].append(r)
    return dict(trials=len(rows), statuses=Counter(r["status"] for r in rows),
                groups=[dict(mode=m, group=g, task=t, **aggregate(items)) for (m,g,t), items in groups.items()])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trials", nargs="+", type=Path)
    rows = [score(path) for path in parser.parse_args().trials]
    print(json.dumps(dict(summary=summary(rows), rows=rows), indent=2, ensure_ascii=False))
