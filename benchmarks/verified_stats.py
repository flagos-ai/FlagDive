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


def summarize(events):
    by = defaultdict(list)
    for event in events:
        by[event["type"]].append(event)
    if len(by["boot"]) != 1 or len(by["result"]) != 1:
        raise ValueError("Expected a single completed trial")
    result = by["result"][0]
    posts, steps = by["post"], by["stepped"]
    if result["status"] not in {"error", "evaluated", "timeout"} or result["profile"]["screenshotPolicy"] not in (
            "baseline", "slots", "focus", "bound"):
        raise ValueError("Unknown result")
    if result["status"] != "error" and (len(posts) != len(steps) or len(steps) != result["steps"]):
        raise ValueError("Unconfirmed action count")
    gaps = []
    for i, (post, step) in enumerate(zip(posts[1:], steps), 1):
        if post["step"] != i or step["step"] != i or post["ms"] < step["ms"]:
            raise ValueError("Out-of-order action")
        gaps.append(post["ms"] - step["ms"])
    shortcuts = Counter(p["shortcut"] for p in posts if p.get("shortcut"))
    closed = by["closed"] + by["inspect.closed"]
    return dict(
        policy=result["profile"]["screenshotPolicy"], status=result["status"],
        reward=float(result["reward"]), steps=int(result["steps"]),
        proposals=len(by["tool_call"]), applied=len(by["tool.applied"]), retired=len(by["tool.retired"]),
        inspections=len(by["focus.read"]), inspection_receipts=len(by["inspect.tool.applied"]),
        refusals=len(by["refused"]), refused_repeats=sum(
            r["status"] == "repeated_without_change" for r in by["refused"]),
        idle_reviews=len(by["idle.review"]), typing_posts=sum(p["action"] == "TYPING" for p in posts),
        top_combo_posts=max(shortcuts.values(), default=0) if by["desktop"] and by["desktop"][0].get("audit") else None,
        screen_changes=sum(s.get("changed") is True for s in steps),
        desktop_to_first_post_ms=posts[0]["ms"] - by["desktop"][0]["ms"] if posts else None,
        next_post_p50_ms=median(gaps) if gaps else None,
        next_post_p95_ms=sorted(gaps)[math.ceil(.95 * len(gaps))-1] if gaps else None,
        elapsed_ms=int(result["ms"]), output_packets=sum(c["output_packets"] for c in closed) if closed else None,
        actor_contexts=len(by["closed"]), read_contexts=len(by["inspect.closed"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", nargs=3, action="append", required=True, metavar=("LABEL", "REVISION", "DIR"))
    writer = None
    for label, revision, folder in parser.parse_args().run:
        if not re.fullmatch("[a-z][a-z0-9-]{0,35}", label) or not re.fullmatch("[0-9a-f]{7,40}", revision):
            parser.error("Use a neutral label and Git revision")
        with (Path(folder) / "events.jsonl").open() as f:
            data = dict(trial=label, revision=revision, **summarize(map(json.loads, f)))
        if writer is None:
            writer = csv.DictWriter(sys.stdout, fieldnames=list(data), lineterminator="\n")
            writer.writeheader()
        writer.writerow(data)


if __name__ == "__main__":
    main()
