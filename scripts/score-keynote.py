"""Score archived Keynote trials without starting Keynote, a client or a model."""
import argparse
import hashlib
import json
import re
import sys
import unicodedata
import zipfile
import zlib
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median
from xml.etree.ElementTree import ParseError

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from FlagDive.plugins.keynote.verify_pptx import normalized, verify


def digest(value):
    raw = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode()).hexdigest()


def sidecar(path, suffix):
    """Trial names can contain dots. Append the extension to the full name."""
    try:
        return path.with_name(path.name + suffix).read_text(errors="replace")
    except OSError:
        return ""


def m4_snapshot(path, suffix):
    match = re.fullmatch(r"\s*M4[ \t]+(\d+)[ \t]+(\d+)[ \t]+(\d+)\s*", sidecar(path, suffix))
    return list(map(int, match.groups())) if match else None


def process_usage(path):
    # macOS /usr/bin/time -l writes bytes for maxrss and seconds for CPU/wall.
    # stderr may include unrelated lines, including nonzero exit diagnostics.
    log = sidecar(path, ".time")
    cpu = re.search(r"^[ \t]*(\d+(?:\.\d+)?)[ \t]+real[ \t]+(\d+(?:\.\d+)?)[ \t]+user[ \t]+"
                    r"(\d+(?:\.\d+)?)[ \t]+sys[ \t]*$", log, re.M)
    rss = re.search(r"^[ \t]*(\d+)[ \t]+maximum resident set size[ \t]*$", log, re.M)
    if not cpu and not rss:
        return None
    wall, user, system = map(float, cpu.groups()) if cpu else (None, None, None)
    return dict(wall_s=wall, user_s=user, sys_s=system, max_rss_bytes=int(rss[1]) if rss else None)


def pages_from_call(call):
    """Use only the accepted call as the reference, never a spoken reply."""
    raw = call["args"]["slides"]
    rows = re.split(r"[;；\r\n]+", raw)
    if len(rows) == 1 and raw.count("|") >= 5:
        # Same restricted fallback as the native plugin. Do not synthesize a
        # missing title, body or layout, or try to align partial triples.
        fields = raw.split("|")
        if (len(fields) % 3 or len(fields) > 48 or len(raw.encode("utf-16-le")) > 6500 * 2
                or re.search(r"｜|\\\||<\||\|>|end of listen", raw, re.I)
                or any(unicodedata.category(c) in ("Cc", "Cf", "Zl", "Zp") for c in raw)):
            raise ValueError("Ambiguous flat slide argument")
        pages = []
        for i in range(0, len(fields), 3):
            kind, title, body = fields[i:i+3]
            title, body = title.strip(), body.strip()
            if (not re.fullmatch("[1-6]", kind) or not title or not body
                    or len(title.encode("utf-16-le")) > 72 * 2 or len(body.encode("utf-16-le")) > 200 * 2):
                raise ValueError("Invalid slide triple")
            pages.append(dict(title=title, body=body))
        return pages
    pages = []
    for row in rows:
        if row.strip():
            _, title, body = (s.strip() for s in re.split("[|｜]", row))
            pages.append(dict(title=title, body=body))
    return pages


def check_files(path, expected, result, replies):
    # IWA counts and ZIP integrity are independent disk checks. Text in
    # Keynote is compared using the archived save/reopen replies, not IWA.
    checks = {}
    try:
        with zipfile.ZipFile(path / "Deck.key") as z:
            names = z.namelist()
            checks["key_pages"] = sum(bool(re.fullmatch(r"Index/Slide(-\d+)?\.iwa", name))
                                      for name in names)
            checks["key_ok"] = ("Index/Document.iwa" in names and z.testzip() is None and
                                len(set(names)) == len(names) and checks["key_pages"] == len(expected))
    except (OSError, zipfile.BadZipFile, RuntimeError, EOFError, zlib.error) as err:
        checks.update(key_ok=False, key_error=type(err).__name__)
    try:
        pptx = verify((path / "Deck.pptx").read_bytes(), expected)
        checks.update(pptx=pptx, pptx_ok=pptx["sha256"] == (result.get("exported") or {}).get("sha256"))
    except (OSError, KeyError, ValueError, RuntimeError, ParseError,
            zipfile.BadZipFile, EOFError, zlib.error) as err:
        checks.update(pptx_ok=False, pptx_error=type(err).__name__)
    text = [normalized(page[key]) for page in expected for key in ("title", "body")]
    for verb in ("save", "reopen"):
        reply = next((r["result"] for r in replies if r["verb"] == verb), None)
        checks[verb + "_matches"] = None if reply is None else bool(text and text == list(map(normalized, reply)))
    return checks


def media(events, result, ready):
    frames, acks, units = (events[k] for k in ("frame", "image.accepted", "unit.done"))
    stats = result.get("stats", {})
    hz, rate = ready.get("video_hz"), ready.get("input_hz")
    rtp = next(iter(events["rtc.rtp"]), {})
    end = next(iter(events["drained"]), {})
    done = next(iter(events["session.done"]), {})
    count = len(frames)
    continuous = bool(count and hz and rate and not stats.get("errors") and len(units) == stats.get("units") and
                      count == len(acks) == stats.get("accepted") == stats.get("frames") == hz * len(units) and
                      end.get("ms_consumed") == 1000 * len(units) and
                      done.get("samples") == stats.get("total_samples") == rate * len(units) and
                      all(f["index"] == i == a["index"] and f["t_ms"] * hz == i * 1000
                          for i, (f, a) in enumerate(zip(frames, acks))) and
                      all(u["index"] == i and u["start_ms"] == i * 1000 for i, u in enumerate(units)))
    span = frames[-1]["rx_ms"] - frames[0]["rx_ms"] if count else 0
    decoded = round((frames[-1]["received"] - frames[0]["received"]) * 1000 / span, 3) if span else None
    return dict(clock_complete=continuous, frames=stats.get("frames"), slots=count, accepted=len(acks),
                masked=sum(f["app"] == "Mask" for f in frames),
                keynote=sum(f["app"] == "Keynote" for f in frames), held=sum(bool(f["held"]) for f in frames),
                distinct_keynote_captures=len({f["capture_id"] for f in frames if f["app"] == "Keynote"}),
                decoded_fps=decoded, audio_ms=end.get("ms_consumed"), rtp_lost=rtp.get("lost"),
                rtp_packets=rtp.get("packets"), max_age_ms=max((f["age_ms"] for f in frames), default=None))


def score(path, options):
    result = json.loads((path / "result.json").read_text())
    events = defaultdict(list)
    for line in (path / "events.jsonl").read_text().splitlines():
        event = json.loads(line)
        events[event["type"]].append(event)

    def first(kind):
        return next(iter(events[kind]), {})

    def elapsed(event, origin="speech.end"):
        if event and first(origin):
            return event["unix_ms"] - first(origin)["unix_ms"]

    task, ready, window = first("input"), first("ready"), first("window")
    runtime, rtc = first("runtime"), first("rtc.negotiated")
    harness = result.get("harness") or runtime.get("harness") or "native"
    brief = task.get("brief") or ""
    profile = dict(mode=task.get("mode"), wav_sha256=task.get("wav_sha256"),
                   brief_sha256=hashlib.sha256(brief.encode()).hexdigest(), tools_sha256=digest(task.get("tools")),
                   model=ready.get("model"), hz=ready.get("video_hz"), m4=task.get("m4"),
                   audio_hz=ready.get("input_hz"), unit_ms=ready.get("unit_ms"),
                   transport=[rtc.get(k) for k in ("capture", "codec", "encoder", "audio")],
                   window=[window.get(k) for k in ("app", "width", "height", "fullscreen")])
    complete = (all(v is not None for v in profile.values()) and task.get("tools") and
                None not in profile["window"] and None not in profile["transport"] and
                profile["model"] == task.get("model") and profile["hz"] == rtc.get("hz") and
                ((profile["mode"] == "audio" and not brief) or
                 (profile["mode"] == "audio+verbatim_text" and brief)))
    profile_id = digest(profile) if complete else None
    calls, replies = events["tool_call"], events["keynote.reply"]
    plan = first("plan")
    matches = [c for c in calls if plan.get("id") and c.get("id") == plan["id"]]
    call = matches[0] if len(matches) == 1 and matches[0].get("name") == "write_and_export_pptx" else None
    pages = pages_from_call(call) if call else []
    flat = bool(len(pages) > 1 and not re.search(r"[;；\r\n]", call["args"]["slides"]))
    checks = check_files(path, pages, result, replies)
    readbacks = [r for r in events["edit.readback"] if r.get("ok")]
    indices = list(range(len(pages)))
    checked = [r["index"] for r in readbacks] == indices
    frames = {f["index"]: f for f in events["frame"]}
    observed = ([r["page"] for r in events["edit.frame"]] == indices and
                all(frames.get(r["index"], {}).get("app") == "Keynote" and
                    frames[r["index"]]["capture_id"] == r["capture_id"] for r in events["edit.frame"]))
    applied = bool(call and any(r["id"] == call["id"] for r in events["tool.applied"]) and
                   any(r["id"] == call["id"] and r["result"].get("ok") for r in events["tool_result"]))
    pi = None
    if harness == "pi":
        def matched(kind):
            return next((r for r in events[kind] if r["id"] == plan.get("id")), {})

        outcome = matched("pi.outcome")
        pi = dict(dispatches=len(events["pi.dispatch"]), updates=len(events["pi.update"]),
                  errors=sum(bool(r["isError"]) for r in events["pi.outcome"]),
                  wall_ms=outcome.get("wall_ms"), duration_ms=outcome.get("duration_ms"),
                  verified=bool(matched("pi.dispatch").get("plugin") == "keynote" and
                                matched("pi.before").get("permitted") and
                                matched("pi.after").get("isError") is False and outcome.get("isError") is False))
    reopened = checks["reopen_matches"] and first("reopen.readback").get("ok")
    ok = bool(result.get("ok") and applied and pages and checked and observed and len(pages) == plan.get("pages") and
              (pi is None or pi["verified"]) and
              (not options.expected_pages or len(pages) == options.expected_pages) and
              checks["key_ok"] and checks["pptx_ok"] and checks["save_matches"] and
              (reopened or not (options.require_reopen or events["reopen.request"])))
    times = dict(first_valid_call=elapsed(call), first_edit=elapsed(first("edit.request")),
                 first_readback=elapsed(readbacks[0] if readbacks else None),
                 first_observed=elapsed(first("edit.frame")), save=elapsed(first("save.request")),
                 export_verified=elapsed(first("export.verified")), reopen=elapsed(first("reopen.readback")),
                 result=elapsed(first("result")))
    # This protocol accepts exactly one batch. Count submissions before the
    # accepted call separately from any duplicate calls after work begins.
    retries = calls.index(call) if call else max(len(calls) - 1, 0)
    # A server error ends the session before onCall. Its message may be
    # repeated in result.json; count the event once, never as a client retry.
    invalid_code = re.compile(r"^invalid_function_call\b")
    server_invalid = sum(bool(invalid_code.match(e.get("message") or "")) for e in events["failure"])
    if not server_invalid and invalid_code.match(result.get("error") or ""):
        server_invalid = 1
    before, after = m4_snapshot(path, ".before"), m4_snapshot(path, ".after")
    # A reset or missing measurement is unknown, not proof of zero traffic.
    delta = after[0] - before[0] if before and after and after[0] >= before[0] else None
    return dict(run=path.name, harness=harness, profile=profile, pi=pi,
                runtime_load_ms=runtime.get("load_ms"), runtime_rss_bytes=runtime.get("rss"),
                process=process_usage(path),
                profile_id=profile_id, ok=ok, reported_ok=result.get("ok"), error=result.get("error"),
                after_speech_ms=times, speech_to_result_ms=elapsed(first("result"), "speech.start"),
                tool_calls=len(calls), retries=retries, recovered=bool(retries and ok),
                planned_pages=plan.get("pages"), flat_triples=flat, state=result.get("state"),
                failed_tool_results=sum(not r["result"].get("ok") for r in events["tool_result"]),
                server_invalid_function_calls=server_invalid,
                invalid=result.get("invalid") if calls else 0, duplicate=result.get("duplicate"), applied=applied,
                reconciled=result.get("reconciled"), errors=len(events["failure"]),
                operation_errors=len(events["operation.failure"]),
                submitted=Counter(r["kind"] for r in events["action"] if r["state"] == "submitted"),
                app_replies=Counter(r["verb"] for r in replies), pages_read_back=len(readbacks),
                pages_observed=len(events["edit.frame"]), frames_match=bool(pages and observed),
                snapshots=len(events["snapshot"]),
                media=media(events, result, ready), files=checks,
                m4_before=before, m4_after=after, m4_requests_delta=delta)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("runs", nargs="+", type=Path)
    parser.add_argument("--expected-pages", type=int)
    parser.add_argument("--require-reopen", action="store_true")
    parser.add_argument("--compact", action="store_true")
    options = parser.parse_args()
    rows, groups = [], defaultdict(list)
    for path in options.runs:
        try:
            row = score(path, options)
        except (OSError, ValueError, TypeError, KeyError, AttributeError, IndexError) as err:
            row = dict(run=path.name, ok=False, read_error=type(err).__name__)
        rows.append(row)
        groups[row.get("profile_id"), row.get("harness")].append(row)
    totals = []
    for (profile, harness), trials in groups.items():
        successes = [r for r in trials if r["ok"]]
        medians = {}
        for key in ("first_valid_call", "first_edit", "first_readback", "export_verified", "result"):
            samples = [r["after_speech_ms"][key] for r in successes if r["after_speech_ms"][key] is not None]
            medians[key] = median(samples) if samples else None
        totals.append(dict(profile_id=profile, harness=harness, attempts=len(trials), successes=len(successes),
                           first_try_successes=sum(not r["retries"] for r in successes),
                           success_rate=len(successes) / len(trials), median_success_ms=medians))
    profiles = {r.get("profile_id") for r in rows}
    same = len(rows) > 1 and len(profiles) == 1 and None not in profiles
    print(json.dumps(dict(same_conditions=same, groups=totals, rows=rows), ensure_ascii=False,
                     indent=None if options.compact else 2))


if __name__ == "__main__":
    main()
