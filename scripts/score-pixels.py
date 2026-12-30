#!/usr/bin/env python3
"""Offline evidence checks for an isolated-window comparison. Never call a model."""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import re
from statistics import mean


def bridge(path):
    counts = []
    for suffix in (".before", ".after"):
        file = path.with_name(path.name+suffix)
        match = re.fullmatch(r"M4 (\d+) \d+ 0", file.read_text().strip()) if file.is_file() else None
        if not match:
            return None
        counts.append(int(match[1]))
    return counts[1]-counts[0] if counts[1]>=counts[0] else None


def expected(path, task):
    (source,) = path.glob("Inputs-*/Sample-*.txt")
    if task == "file":
        return source.name
    if task == "excerpt":
        (value,) = re.findall(r"^领取码：([0-9]{6})$", source.read_text(), re.M)
        return value
    if task != "three":
        raise ValueError("task")
    (page,) = path.glob("Web-*.html")
    (label,) = re.findall(r">(Note-\d+)</p>", page.read_text())
    return source.name+" "+label


def score(path):
    row = dict(trial=path.name, group=path.name[0], task="unknown", status="incomplete", verified=False)
    try:
        events = [json.loads(line) for line in (path/"events.jsonl").read_text().splitlines()]
        types = defaultdict(list)
        for event in events:
            types[event["type"]].append(event)
        (trial,) = types["trial"]
        group = trial["group"]
        row.update(group=group, task=trial["task"], wav=trial["wav_sha256"], bridge_delta=bridge(path))
        (start,), (done,), (judge,) = types["input"], types["computer.done"], types["judge"]
        (rtc,) = types["rtc.negotiated"]
        stats = done["stats"]
        frames = types["frame"]
        captures = {e["id"]:e for e in types["capture"]}
        useful = [f for f in frames if f["app"]!="Mask"]
        windows = list(dict.fromkeys(f["app"] for f in useful))
        calls = types["tool_call"]
        actions = {c["id"]:c for c in calls}
        dispatched = {d["id"]:d["name"] for d in types["pi.dispatch"] if d["plugin"]=="computer"}
        submitted = {s["id"]:s for s in types["input.submit"]}
        sent = types["input.sent"]
        end = start["ms"] + 1000 + start["duration_ms"]
        delta = lambda e: round(e["ms"]-end, 2)
        changed = next((f for f in useful if sent and f["ms"]>sent[0]["ms"] and f["app"]!="finder"), None)
        opened = any(f["app"]=="source" and any(
            actions[s["id"]]["name"]=="double_click" and s["ms"]<f["ms"] for s in sent) for f in useful)
        changes = [s for s in sent if actions[s["id"]]["name"]=="type"]
        row.update(frames=len(frames), accepted=stats["accepted"], masks=len(frames)-len(useful),
                   held=sum(bool(f["held"]) for f in frames), windows=windows, opened=opened,
                   first_send_ms=delta(sent[0]) if sent else None,
                   first_window_ms=delta(changed) if changed else None,
                   to_judge_ms=delta(judge), calls=len(calls), sent=len(sent), writes=len(changes),
                   ax_reads=len(types["ax.observe"]), rejected=len(types["input.rejected"]),
                   finish_requested=done["done"], stop=done["stop"], planner=done["plannerRequests"],
                   failure=(types["failure"] or [{}])[-1].get("message"),
                   age_ms=round(mean(f["age_ms"] for f in useful), 2) if useful else None,
                   rate=round(1000*(len(frames)-1)/(frames[-1]["rx_ms"]-frames[0]["rx_ms"]), 3)
                   if len(frames)>1 and frames[-1]["rx_ms"]>frames[0]["rx_ms"] else None)
        answer = expected(path, trial["task"])
        (draft,) = path.glob("Draft-*.txt")
        row["disk_match"] = draft.read_bytes()==answer.encode()
        protocol = (start["model"]=="MiniCPM-o-5_5" and start["transcript"] is False
                    and start["m4"] is False and done["plannerRequests"]==0 and row["bridge_delta"] in (0,None)
                    and trial["group"]==start["group"]==done["group"]==judge["group"]
                    and group in ("B","C") and trial["task"]==judge["task"]
                    and (group!="C" or (not types["ax.observe"] and all(c["name"]!="observe" for c in calls)))
                    and rtc["capture"]=="SCStream" and rtc["hz"]==10 and rtc["codec"]=="H264"
                    and useful and all(captures[f["capture_id"]].get("stamp") and
                                       captures[f["capture_id"]]["app"]==f["app"] for f in useful)
                    and all(s["id"] in submitted and dispatched.get(s["id"])==actions[s["id"]]["name"]
                            and s["ms"]<done["ms"] for s in sent)
                    and stats["frames"]==stats["accepted"]==len(frames)
                    and not stats["errors"] and judge["ms"]>=done["ms"])
        if not protocol:
            row["status"]="invalid_or_incomplete_stream"
        elif (judge["verified"] and not judge["blocked"] and judge.get("actual")==answer and
              any(submitted[s["id"]]["scope"]=="draft" for s in changes)):
            row.update(verified=True,status="verified")
        elif not calls:
            row["status"]="no_call"
        elif trial["task"]=="excerpt" and not opened:
            row["status"]="source_not_opened"
        elif not changes:
            row["status"]="no_write"
        else:
            row["status"]="unverified_write"
    except (OSError,KeyError,TypeError,ValueError,IndexError,AttributeError) as exc:
        row["problem"]=type(exc).__name__
    return row


def summarize(rows):
    groups=defaultdict(list)
    for row in rows:
        groups[(row["group"],row["task"],row.get("wav"))].append(row)
    return [dict(group=group, task=task, wav=wav, n=len(samples),
                 verified=sum(r["verified"] for r in samples), statuses=Counter(r["status"] for r in samples),
                 opened=sum(bool(r.get("opened")) for r in samples),
                 bridge_delta=sum(r["bridge_delta"] for r in samples)
                 if all(r.get("bridge_delta") is not None for r in samples) else None)
            for (group,task,wav), samples in groups.items()]


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("runs",nargs="+",type=Path)
    rows=[score(p) for p in parser.parse_args().runs]
    print(json.dumps(dict(groups=summarize(rows),rows=rows),indent=2,ensure_ascii=False))
