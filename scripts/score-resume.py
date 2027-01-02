"""Audit a single Keynote plan interrupted by successive title corrections.

python3 -B scripts/score-resume.py run --pages 6 --expect-title 1=First --expect-title 3=Third

Page arguments are one-based. Only typed Pi calls supply the original content.
Re-read the native ZIP and PPTX, and compare exact save/reopen text from Keynote.
An idle player has no measured stop latency. No Keynote or model is started.
"""
import argparse
import json
import runpy
from collections import Counter, defaultdict
from pathlib import Path

live = runpy.run_path(str(Path(__file__).with_name("score-live.py")))
shared, delta = live["shared"], live["delta"]


def flat(pages):
    return [page[k] for page in pages for k in ("title", "body")]


def ordered(*items):
    return all(items) and all(a["_seq"] < b["_seq"] for a, b in zip(items, items[1:]))


def score(path, pages, expect_titles):
    targets = list(expect_titles.items())
    last = len(targets)
    if not targets or not 1 <= pages <= 16 or not all(
            0 < number < pages and text.strip() and (not idx or targets[idx-1][0] < number)
            for idx, (number, text) in enumerate(targets)):
        raise ValueError("Use increasing page numbers before the last page and nonempty titles")

    events = defaultdict(list)
    active = stale_writes = stale_actions = 0
    for seq, line in enumerate((path / "events.jsonl").read_text().splitlines()):
        e = json.loads(line)
        e["_seq"] = seq
        kind = e["type"]
        events[kind].append(e)
        if kind == "interrupt":
            active += 1
        # Native replies can arrive late. Only new commands count as writes.
        if e.get("generation") != active:
            stale_writes += kind in live["REQUESTS"]
            stale_actions += kind in ("pi.dispatch", "intent") or (kind == "action" and e["state"] == "submitted")

    def find(event, **attrs):
        return [e for e in events[event] if all(e.get(k) == v for k, v in attrs.items())]

    def one(event, **attrs):
        found = find(event, **attrs)
        return found[0] if len(found) == 1 else {}

    def first(event, **attrs):
        return next(iter(find(event, **attrs)), {})

    def reply(verb):
        return one("keynote.reply", verb=verb)

    task, end = one("input"), one("result")
    start = one("speech.start", clip=0).get("unix_ms")
    spoken = one("speech.end", clip=0)
    verified = one("export.verified", generation=last, ok=True, pages=pages)
    before, after = (shared["m4_snapshot"](path, ext) for ext in (".before", ".after"))
    m4 = after[0] - before[0] if before and after and after[0] >= before[0] else None
    retired = {(e["generation"], e["id"]) for e in events["retired"]}
    denied = {(e["generation"], e["id"]) for e in events["tool_result"] if e["result"].get("ok") is False}
    failures = {(e["generation"], e["id"]) for e in events["edit.failure"] + find("pi.outcome", isError=True)}
    window = one("window")
    wid = window.get("window_id")
    submitted = find("action", state="submitted")
    inserts = find("edit.request", kind="insert")
    checks = dict(
        model=task.get("model") == end.get("model") == "MiniCPM-o-5_5" and task.get("harness") == "pi",
        m4_disabled=task.get("m4") is False and end.get("m4") is False and m4 == 0
        and before[1:] == after[1:] and before[2] == 0,
        same_document=bool(wid and window.get("app") == "com.apple.Keynote" and reply("prepare").get("result")
                           and ordered(reply("prepare"), window, first("edit.request"))
                           and all(e.get("window_id") == wid for e in submitted + events["reconcile"])),
        speech=bool(start is not None and ordered(one("speech.start", clip=0), spoken)
                    and len(events["speech.start"]) == len(events["speech.end"]) == last+1
                    and len(events["interrupt"]) == last),
        no_stale_writes=stale_writes == stale_actions == 0,
        inserts=[e.get("index") for e in inserts] == list(range(pages)),
        verified=end.get("state") == "verified" and end.get("pages") == pages and end.get("generation") == last
        and all(end.get(k) is True for k in ("ok", "reopened", "exported")),
    )
    row = dict(trial=path.parent.name if path.name == "run" else path.name,
               status="failed" if end else "incomplete", checks=checks, pages=end.get("pages"),
               reason=end.get("reason"), m4_requests=m4, inserts=len(inserts), replacements=len(find("edit.request", kind="replace")),
               old_writes=stale_writes, old_actions=stale_actions, calls=len(events["tool_call"]),
               failed_calls=len((failures | denied) - retired), retired_calls=len(retired),
               invalid_function_calls=sum("invalid_function_call" in e.get("message", "") for e in events["failure"]),
               clip_hashes=[c["pcm_sha256"] for c in task.get("clips", [])],
               window_ready_ms=delta(window, task.get("unix_ms")), initial_ready_ms=delta(first("ready"), task.get("unix_ms")),
               elapsed_ms=delta(end, start), content_request_ms=delta(first("edit.request"), start),
               content_readback_ms=delta(first("edit.readback", ok=True), start),
               end_to_content_ms=delta(first("edit.request"), spoken.get("unix_ms")),
               end_to_export_ms=delta(verified, one("speech.end", clip=last).get("unix_ms")),
               corrections=[])

    # Keep the document verdict independent of the optional conversation
    # probe. Missing probes are not evidence of zero false interruptions.
    probe = one("side.start")
    if probe:
        after_page = probe["after"]
        gen = probe["generation"]
        def following(event, **attrs):
            return next((e for e in find(event, **attrs) if e["_seq"] > probe["_seq"]), {})
        finish = following("side.end")
        report = following("progress.local", generation=gen)
        resume = following("edit.request", kind="insert", index=after_page, generation=gen)
        cut = following("interrupt", old=gen)
        prior = one("edit.readback", kind="insert", index=after_page-1, ok=True)
        held = following("admission.held")
        interrupted = bool(cut and (not resume or ordered(cut, resume)))
        if interrupted:
            resume = {}
        row["side"] = dict(
            complete=bool(finish), admission_ms=held.get("blocked_ms"),
            interrupted=interrupted,
            correct_progress=bool(ordered(prior, probe, report) and report.get("confirmed") == after_page),
            continued=bool(ordered(probe, finish, resume)),
            end_to_report_ms=delta(report, finish.get("unix_ms")),
            end_to_continue_ms=delta(resume, finish.get("unix_ms")))

    # Link each plan/continuation to a typed dispatch, including cancelled
    # batches whose unexecuted suffix must not be counted as a failed call.
    calls, intents = [], []
    for gen in range(last+1):
        accepted = [e for e in find("intent", generation=gen) if (gen, e["id"]) not in denied]
        intent = accepted[0] if len(accepted) == 1 else {}
        ref = dict(generation=gen, id=intent.get("id"))
        call = one("tool_call", **ref)
        dispatch = one("pi.dispatch", plugin="keynote", **ref)
        checks["pi"] = checks.get("pi", True) and bool(
            ref["id"] and ordered(one("ready", generation=gen), call, dispatch, one("pi.before", permitted=True, **ref), intent)
            and call["name"] == dispatch["name"] and one("ready", generation=gen).get("model") == task.get("model"))
        calls.append(call)
        intents.append(intent)
    plan = one("plan.accepted")
    original = live["planned_pages"](calls[0]) if calls[0].get("name") == "edit_keynote" else []
    checks["plan"] = (len(original) == pages == plan.get("count") == task.get("planPages") and plan.get("generation") == 0
                      and len({p["title"] for p in original}) == pages and all(t for t in flat(original))
                      and flat(plan.get("pages", [])) == flat(original)
                      and intents[0].get("kinds") == ["insert"] * pages
                      and ordered(intents[0], plan, first("edit.request")))
    # Derive the expected document at each break from the original model
    # action, never from the application's own success flags or final output.
    expected = [p.copy() for p in original]
    checks["reconciled"] = len(events["reconcile"]) == len(events["plan.resume"]) == last
    checks["title_only"] = len(find("edit.request", kind="replace")) == last
    for gen, (n, title) in enumerate(targets, 1):
        begin, finish = (one(k, clip=gen) for k in ("speech.start", "speech.end"))
        cut = one("interrupt", generation=gen, reason="speech", old=gen-1)
        onset = cut.get("onset_ms")
        flush = first("audio.flushed", generation=gen)
        ready = one("ready", generation=gen)
        reconciled = one("reconcile", generation=gen, match=True, pages=n)
        observed = first("keynote.reply", generation=gen, verb="observe")
        change = dict(generation=gen, kind="replace", index=n-1, field="title")
        request = one("edit.request", **change)
        readback = one("edit.readback", ok=True, count=n, **change)
        resume = one("plan.resume", generation=gen, count=pages, remaining=pages-n, **{"from": n})
        before_break = one("edit.readback", kind="insert", generation=gen-1, ok=True, count=n, index=n-1)
        next_insert = one("edit.request", generation=gen, kind="insert", index=n)
        done_ms = finish.get("unix_ms")
        row["corrections"].append(dict(
            page=n, title=title, block_ms=cut.get("blocked_ms"), playing=flush.get("playing"),
            onset_to_flush_ms=delta(flush, onset) if flush.get("playing") is True else None,
            onset_to_ready_ms=delta(ready, onset), reconnect_ms=delta(ready, cut.get("unix_ms")),
            onset_to_correction_ms=delta(readback, onset),
            end_to_request_ms=delta(request, done_ms), end_to_correction_ms=delta(readback, done_ms),
            end_to_continue_ms=delta(next_insert, done_ms), correction_to_continue_ms=delta(next_insert, readback.get("unix_ms"))))
        checks["speech"] &= (ordered(one("speech.end", clip=gen-1), before_break, begin, cut, finish, request)
                             and onset is not None and begin["unix_ms"] <= onset <= cut["unix_ms"])
        checks["reconciled"] &= (ordered(cut, observed, reconciled, intents[gen], request, readback, resume, next_insert)
                                 and observed.get("result") == flat(expected[:n]))
        args = calls[gen].get("args", {})
        checks["title_only"] &= (len(expected) == pages and expected[n-1]["title"] != title
                                 and calls[gen].get("name") == "replace_text"
                                 and set(args) == {"text", "resume", "export"}
                                 and args["text"].strip() == title and args["resume"] is True
                                 and type(args.get("export")) is bool and (gen != last or args["export"])
                                 and args["export"] is resume.get("exportFile") is intents[gen].get("exportFile")
                                 and intents[gen].get("kinds") == ["replace"])
        if n <= len(expected):
            expected[n-1]["title"] = title
        checks["reconciled"] &= any(ordered(readback, e, resume) and e["result"] == flat(expected[:n])
                                     for e in find("keynote.reply", generation=gen, verb="observe"))

    # Audit every transition, including replies between a request and its
    # readback. Later edits must not conceal an earlier change to the body.
    operations = []
    gen = 0
    for idx, page in enumerate(original):
        operations.append((gen, "insert", idx, page))
        if idx+1 in expect_titles:
            gen += 1
            operations.append((gen, "replace", idx, expected[idx]))
    replies = [e for e in events["keynote.reply"] if e["verb"] in ("insert", "replace")]
    checks["native"] = len(operations) == len(replies) == len(events["edit.request"]) == len(events["edit.readback"]) == pages+last
    prior = plan
    for op, req, rep, ack in zip(operations, events["edit.request"], replies, events["edit.readback"]):
        gen, kind, idx, page = op
        values = rep["result"]
        checks["native"] &= (ordered(prior, req, rep, ack) and req["generation"] == gen
                             and req["kind"] == rep["verb"] == ack["kind"] == kind
                             and req["index"] == ack["index"] == idx and ack.get("ok") is True
                             and ack["count"] == idx+1 and values[:3] == [str(idx+1), page["title"], page["body"]]
                             and not any(values[3:]))
        prior = ack
    checks["same_document"] &= [(e["generation"], e["kind"], e["index"]) for e in submitted] == (
        [op[:3] for op in operations] + [(last, "save", pages), (last, "export", pages)])

    ref = dict(generation=last, id=intents[-1].get("id"))
    tool_result = one("tool_result", **ref)
    checks["export"] = (ordered(prior, one("save.request"), reply("save"), one("save.readback", pages=pages),
                                one("export.request"), reply("export"), verified, one("pi.outcome", isError=False, **ref),
                                tool_result, one("tool.applied", **ref),
                                one("turn.done", gen=last, receipt=ref["id"], interrupted=False),
                                reply("reopen"), one("reopen.readback", ok=True, pages=pages), end)
                        and all(tool_result["result"].get(k) is True for k in ("ok", "exported"))
                        and tool_result["result"].get("pages") == pages and reply("export")["result"] == ["exported"]
                        and reply("save")["result"] == reply("reopen")["result"] == flat(expected))
    files = row["files"] = shared["check_files"](path, expected, {"exported": verified}, events["keynote.reply"])
    checks["disk"] = (all(files.get(k) for k in ("key_ok", "pptx_ok", "save_matches", "reopen_matches"))
                      and files["pptx"]["extra_texts"] == 0 and files["pptx"]["editable_texts"] == 2 * pages)
    if all(checks.values()):
        row["status"] = "resume_verified"
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("trials", nargs="+", type=Path)
    parser.add_argument("--pages", required=True, type=int)
    parser.add_argument("--expect-title", required=True, action="append", metavar="PAGE=TITLE")
    options = parser.parse_args()
    targets = {}
    for spec in options.expect_title:
        n, _, text = spec.partition("=")
        if not n.isdecimal() or not max(targets, default=0) < int(n) < options.pages <= 16 or not text.strip():
            parser.error("Specify increasing PAGE=TITLE pairs before the last page (up to 16 slides)")
        targets[int(n)] = text
    rows = []
    for path in options.trials:
        try:
            rows.append(score(path, options.pages, targets))
        except (KeyError, ValueError, OSError, IndexError, TypeError, AttributeError) as err:
            rows.append(dict(trial=path.name, status="incomplete", error=str(err)))
    print(json.dumps(dict(summary=dict(trials=len(rows), statuses=Counter(r["status"] for r in rows)),
                          rows=rows), indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
