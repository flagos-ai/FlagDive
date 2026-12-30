"""Offline scoring of two-clip Keynote trials. No model or desktop required.

python3 -B scripts/score-live.py --expect-title 'New title' runs/revision-*/ runs/stop-*/

Times ending in _ms are relative to clip 0 start unless otherwise indicated.
A preview is not a content edit. Playback latency requires playing=true.
Without an explicit expectation, text is checked against the model's tool
argument only. The scorer cannot infer the spoken target from a waveform.
"""
import argparse
import json
import re
import runpy
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

shared = runpy.run_path(str(Path(__file__).with_name("score-keynote.py")))
REQUESTS = ("edit.request", "save.request", "export.request")
EXPORT = re.compile(r"(?:保存并)?导出(?:PPTX?)?", re.I)


def delta(event, origin):
    if event and origin is not None:
        return event["unix_ms"] - origin


def correction(call):
    """Independently parse only a single-field correction, optionally with export."""
    if call.get("name") == "replace_text":
        args = call["args"]
        if (set(args) != {"field", "text", "export"} or type(args["export"]) is not bool
                or not isinstance(args["text"], str) or not args["text"].strip()):
            return None, None, False
        key = {"标题": "title", "title": "title", "正文": "body", "body": "body"}.get(args["field"])
        return key, args["text"].strip(), args["export"]
    if call.get("name") != "edit_keynote":
        return None, None, False
    parts = [s.strip() for s in re.split(r"[;；\r\n]+", call["args"]["action"]) if s.strip()]
    export = bool(parts and EXPORT.fullmatch(parts[-1]))
    if export:
        parts.pop()
    match = re.fullmatch(r"(?:改|修改)?(标题|正文)\s*[|｜]\s*([^|｜]+)", parts[0]) if len(parts) == 1 else None
    if not match:
        return None, None, export
    return ("title" if match[1] == "标题" else "body"), match[2].strip(), export


def planned_pages(call, cover=False):
    """Recover only the text provided by a typed model call."""
    if call.get("name") == "add_slide":
        args = call.get("args")
        if not isinstance(args, dict):
            return []
        fields = ("title", "eyebrow", "subtitle", "focus1", "focus2", "focus3")
        if cover and set(args) == set(fields):
            for value in args.values():
                if (not isinstance(value, str) or not value.strip() or "end of listen" in value.lower()
                        or any(c in "|｜" or unicodedata.category(c) in ("Cc", "Cf", "Cs", "Zl", "Zp")
                               for c in value)):
                    return []
            title, *parts = (args[k].strip() for k in fields)
            body = "|".join(parts)
            # Mirror the adapter's UTF-16 code-unit limits (String.length in JS).
            if len(title.encode("utf-16-le")) // 2 > 72 or len(body.encode("utf-16-le")) // 2 > 200:
                return []
            return [{"title": title, "body": body}]
        # Earlier recordings used a single delimited body and a layout name.
        if (set(args) != {"title", "body", "layout"}
                or not isinstance(args["layout"], str)
                or args["layout"].strip().lower() not in ("封面", "聚焦", "并列", "流程", "强调", "收尾",
                    "title slide", "title", "cover", "title and content", "title and body", "标题与正文", "标题和内容", "two content")
                or not all(isinstance(args[k], str) and args[k].strip() for k in ("title", "body"))):
            return []
        page = {k: args[k].strip() for k in ("title", "body")}
        if cover:
            separator = r"[|｜]" if re.search(r"[|｜]", page["body"]) else r"\n"
            parts = [s.strip() for s in re.split(separator, page["body"])]
            if len(parts) != 5 or any(not s or re.search(r"[\n\r\u2028\u2029]", s) for s in parts):
                return []
            page["body"] = "|".join(parts)
        return [page]
    if cover:
        return []
    field = {"edit_keynote": "action", "add_keynote_pages": "slides", "write_and_export_pptx": "slides"}
    if call.get("name") not in field:
        return []
    raw = call["args"][field[call["name"]]]
    parts = [s.strip() for s in re.split(r"[;；\r\n]+", raw) if s.strip()]
    if parts and EXPORT.fullmatch(parts[-1]):
        parts.pop()
    return [page for part in parts for page in shared["pages_from_call"]({"args": {"slides": part}})]


def score(path, expect_title=None, expect_body=None):
    events = defaultdict(list)
    rows = []
    for line in (path / "events.jsonl").read_text().splitlines():
        e = json.loads(line)
        e["_seq"] = len(rows)
        rows.append(e)
        events[e["type"]].append(e)

    def matching(event_type, **attrs):
        return [e for e in events[event_type] if all(e.get(k) == v for k, v in attrs.items())]

    def first(event_type, **attrs):
        return next(iter(matching(event_type, **attrs)), {})

    def ordered(*items):
        return all(items) and all(a["_seq"] < b["_seq"] for a, b in zip(items, items[1:]))

    def linked(intent, completed_by=None):
        if not intent or not intent.get("id"):
            return False
        ref = dict(id=intent["id"], generation=intent["generation"])
        call = first("tool_call", **ref)
        dispatch = first("pi.dispatch", plugin="keynote", **ref)
        if not ordered(call, dispatch, first("pi.before", permitted=True, **ref), intent):
            return False
        if call["name"] != dispatch["name"]:
            return False
        if completed_by is None:
            return True
        result = first("tool_result", **ref)
        return (ordered(intent, completed_by, first("pi.outcome", isError=False, **ref), result,
                        first("tool.applied", **ref), end)
                and result["result"].get("ok") is True and result["result"].get("exported") == intent["exportFile"])

    task, end = first("input"), first("result")
    cover = task.get("cover") is True
    start = first("speech.start", clip=0).get("unix_ms")
    spoken = first("speech.end", clip=0)
    second = first("speech.start", clip=1)
    interrupt = first("interrupt", reason="speech")
    onset = interrupt.get("onset_ms")
    gen = interrupt.get("generation")
    flush = first("audio.flushed", generation=gen) if interrupt else {}
    ready = first("ready", generation=gen) if interrupt else {}
    stop = first("voice_stop")
    before, after = (shared["m4_snapshot"](path, suffix) for suffix in (".before", ".after"))
    m4 = after[0] - before[0] if before and after and after[0] >= before[0] else None
    after_block = rows[interrupt["_seq"] + 1:] if interrupt else []
    writes = [e for e in after_block if e["type"] in REQUESTS]
    stale = [e for e in writes if e["generation"] < gen]
    stale_actions = [e for e in after_block if e["generation"] < gen and
                     (e["type"] in ("intent", "pi.dispatch") or (e["type"] == "action" and e["state"] == "submitted"))]
    retired = {(e["generation"], e["id"]) for e in events["retired"]}
    denied = [e for e in events["tool_result"] if e.get("result", {}).get("ok") is False]
    failed = {(e["generation"], e["id"]) for e in matching("pi.outcome", isError=True)
              + events["edit.failure"] + denied} - retired
    accepted = [e for e in events["intent"] if (e["generation"], e["id"]) not in failed]
    invalid = sum("invalid_function_call" in e["message"] for e in events["failure"])
    invalid = invalid or int("invalid_function_call" in end.get("reason", ""))
    row = dict(trial=path.name, status="not_triggered" if not interrupt else "failed",
               state=end.get("state"), reason=end.get("reason"), pages=end.get("pages"),
               m4_requests=m4, model=task.get("model"), harness=task.get("harness"),
               clip_hashes=[c["pcm_sha256"] for c in task.get("clips", [])],
               preview_visible_ms=delta(first("preview.visible"), start),
               speech_end_ms=delta(spoken, start), second_start_ms=delta(second, start),
               second_end_ms=delta(first("speech.end", clip=1), start),
               content_request_ms=delta(first("edit.request"), start),
               content_readback_ms=delta(first("edit.readback", ok=True), start),
               end_to_content_ms=delta(first("edit.request"), spoken.get("unix_ms")),
               block_ms=interrupt.get("blocked_ms"), playing=flush.get("playing"),
               onset_to_flush_ms=delta(flush, onset) if flush.get("playing") is True else None,
               onset_to_ready_ms=delta(ready, onset), reconnect_ms=delta(ready, interrupt.get("unix_ms")),
               onset_to_stop_ms=delta(stop, onset), stop_to_check_ms=delta(first("stop.readback"), stop.get("unix_ms")),
               elapsed_ms=delta(end, start), old_writes=len(stale), old_actions=len(stale_actions),
               triggered=bool(second and interrupt), second_started=bool(second),
               writes_after_interrupt=len(writes), calls=len(events["tool_call"]), applied=len(events["tool.applied"]),
               failed_calls=len(failed), retired_calls=len(retired), invalid_function_calls=invalid)
    row["connections"] = len(events["rtc.negotiated"])
    row["rotations"] = len(events["relay.rotate"])
    row["startup_retries"] = len(events["startup.retry"])
    row["recovered_frames"] = len(events["frame.recovered"])
    row["turns"] = []
    for finished in events["turn.done"]:
        # A retired turn can finish during the next generation. Its explicit
        # gen is the owner of its counters, not the log's current generation.
        owner = finished.get("gen")
        stream = defaultdict(list)
        for e in rows:
            if e.get("generation") == owner:
                stream[e["type"]].append(e)
        if not stream["frame"]:
            continue
        stats = shared["media"](stream, finished, first("ready", generation=owner))
        row["turns"].append(dict(generation=owner, interrupted=finished.get("interrupted"),
                                  **stats))
    if len(events["result"]) != 1 or not task:
        return dict(row, status="incomplete")
    if not interrupt:
        return row

    # Pair by order. Keynote can acknowledge an already submitted Apple event
    # under the new generation. A reply alone is not a new write.
    requests = matching("edit.request", kind="insert", generation=0)
    inserts = matching("keynote.reply", verb="insert")
    original = [value for reply in inserts for value in reply["result"][1:3]]
    count = len(inserts)
    plans = [i for i in accepted if i["generation"] == 0 and "insert" in i["kinds"]]
    planned = [p for plan in plans for p in planned_pages(first("tool_call", generation=0, id=plan["id"]), cover)]
    row["pending_inserts"] = len(planned) - count
    row["late_insert_replies"] = sum(ordered(interrupt, e) for e in inserts)
    observed = first("keynote.reply", verb="observe", generation=gen)
    reconciled = first("reconcile", generation=gen, match=True, pages=count)
    checks = row["checks"] = dict(
        pi=task.get("harness") == "pi" and task.get("model") == end.get("model") == "MiniCPM-o-5_5",
        m4_disabled=task.get("m4") is False and end.get("m4") is False and m4 == 0,
        speech=ordered(first("speech.start", clip=0), second, interrupt) and len(events["interrupt"]) == 1
        and gen == 1 and interrupt.get("old") == 0 and onset is not None,
        original=bool(count and count == len(requests) == end.get("pages") and plans
                      and all(linked(p) for p in plans) and ordered(plans[0], requests[0], second)
                      and original == [p[k] for p in planned[:count] for k in ("title", "body")]
                      and len(original) == 2 * count and all(ordered(req, reply, observed)
                          and req["index"] == idx and reply["result"][0] == str(idx + 1)
                          for idx, (req, reply) in enumerate(zip(requests, inserts)))),
        reconciled=ordered(interrupt, observed, reconciled) and observed["result"] == original,
        no_stale_writes=not stale and not stale_actions,
    )
    if cover:
        checks["single_cover"] = (count == len(plans) == len(planned) == 1
                                  and not any(inserts[0]["result"][3:]))
    if stop:
        final = next((e for e in matching("keynote.reply", verb="observe") if e["_seq"] > stop["_seq"]), {})
        check = first("stop.readback", unchanged=True, pages=count, exported=False)
        checks.update(stopped=end.get("state") == "cancelled" and end.get("reason") == "voice_stop"
                      and end.get("ok") is False and end.get("exported") is False,
                      unchanged=ordered(interrupt, stop, final, check, end) and final["result"] == original,
                      no_more_writes=not writes and len(events["edit.request"]) == count and not events["save.request"]
                      and not events["export.request"] and not (path / "Deck.pptx").exists())
        if all(checks.values()):
            row["status"] = "stop_verified"
        return row

    resumed = [i for i in accepted if i["generation"] == gen]
    replacement = next((i for i in resumed if i["kinds"] == ["replace"]), {})
    export = next((i for i in resumed if i["exportFile"]), {})
    call = first("tool_call", generation=gen, id=replacement.get("id"))
    key, value, combined = correction(call)
    row.update(field=key, replacement=value, target_specified=expect_title is not None or expect_body is not None)
    if cover:
        checks["cover_title_only"] = call.get("name") == "replace_text" and key == "title" and combined
    if not key or not count:
        checks["correction"] = False
        return row
    expected = [dict(title=t, body=b, cover=cover) for t, b in zip(original[::2], original[1::2])]
    old = expected[-1][key]
    expected[-1][key] = value
    req = first("edit.request", generation=gen, kind="replace", index=count-1, field=key)
    reply = first("keynote.reply", generation=gen, verb="replace")
    readback = first("edit.readback", generation=gen, kind="replace", index=count-1, field=key, ok=True)
    verified = first("export.verified", generation=gen, ok=True, pages=count)
    export_call = first("tool_call", generation=gen, id=export.get("id"))
    row["onset_to_correction_ms"] = delta(readback, onset)
    last_spoken = first("speech.end", clip=1).get("unix_ms")
    row["end_to_correction_ms"] = delta(readback, last_spoken)
    row["end_to_export_ms"] = delta(verified, last_spoken)
    row["files"] = files = shared["check_files"](path, expected, {"exported": verified}, events["keynote.reply"])
    checks.update(
        single_change=bool(value and old != value and [k for i in resumed for k in i["kinds"]] == ["replace"]
                           and [w["type"] for w in writes] == list(REQUESTS)
                           and len(events["edit.request"]) == count + 1 and len(events["save.request"]) == 1
                           and len(events["export.request"]) == 1 and len(matching("keynote.reply", verb="replace")) == 1),
        target=(expect_title is None or (key, value) == ("title", expect_title))
        and (expect_body is None or (key, value) == ("body", expect_body)),
        replaced=ordered(reconciled, replacement, req, reply, readback)
        and reply["result"] == [str(count), expected[-1]["title"], expected[-1]["body"]],
        receipts=linked(replacement, readback) and linked(export, verified)
        and ((combined and replacement == export) or (not combined and export_call.get("name") == "edit_keynote"
             and EXPORT.fullmatch(export_call["args"]["action"].strip()) is not None
             and ordered(readback, export, first("save.request")))),
        exported=ordered(readback, first("save.request", generation=gen), first("keynote.reply", verb="save"),
                         first("save.readback", pages=count), first("export.request", generation=gen), verified,
                         first("tool.applied", generation=gen, id=export.get("id")),
                         first("turn.done", gen=gen, receipt=export.get("id"), interrupted=False),
                         first("keynote.reply", verb="reopen"), first("reopen.readback", ok=True, pages=count), end),
        disk=all(files.get(k) for k in ("key_ok", "pptx_ok", "save_matches", "reopen_matches"))
        and files["pptx"]["extra_texts"] == 0,
        verified=end.get("state") == "verified" and all(end.get(k) is True for k in ("ok", "reopened", "exported")),
    )
    if all(checks.values()):
        row["status"] = "revision_verified"
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--expect-title")
    group.add_argument("--expect-body")
    parser.add_argument("trials", nargs="+", type=Path)
    args = parser.parse_args()
    rows = []
    for path in args.trials:
        try:
            rows.append(score(path, args.expect_title, args.expect_body))
        except (KeyError, IndexError, TypeError, ValueError, OSError) as err:
            rows.append(dict(trial=path.name, status="incomplete", error=str(err)))
    summary = dict(trials=len(rows), statuses=Counter(r["status"] for r in rows),
                   failed_trials=sum(r.get("state") == "failed" for r in rows),
                   playing_samples=sum(r.get("onset_to_flush_ms") is not None for r in rows))
    for key in ("failed_calls", "invalid_function_calls", "old_actions", "old_writes"):
        summary[key] = sum(r.get(key, 0) for r in rows)
    print(json.dumps(dict(summary=summary, rows=rows), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
