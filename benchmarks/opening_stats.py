"""Audit pre-input control flow from completed operator trials. No task data leaves the reader."""
import argparse
import csv
import json
from pathlib import Path
import sys

if __package__:
    from .verified_batch import read_row
    from .verified_stats import summarize
else:
    from verified_batch import read_row
    from verified_stats import summarize


def category(status):
    if status in ("use_one_normalized_x_y_point", "describe_one_visible_target",
                  "pointer_requires_kind_and_point", "pointer_requires_kind_and_target"):
        return "pointer"
    if status in ("unsupported_key_choose_another_control", "modifier_only_send_complete_shortcut_in_one_key_call"):
        return "key"
    return status if status in ("target_unconfirmed", "scene_changed", "field_mismatch_refocus", "idle") else "other"


def audit(events):
    stats = summarize(events)
    # Partition client time only. Do not subtract VM timestamps from
    # client timestamps or attribute the remainder solely to inference.
    leading = []
    for post, step in zip((e for e in events if e["type"] == "post"),
                          (e for e in events if e["type"] == "stepped")):
        if post["action"] != "WAIT":
            break
        leading.append(step["ms"]-post["ms"])
    first = next((i for i, e in enumerate(events) if e["type"] == "post"), len(events))
    early = events[:first]
    views = [e for e in early if e["type"] == "opening.view"]
    ready = [e for e in early if e["type"] == "opening.ready"]
    if any(e["type"] in ("opening.view", "opening.ready") for e in events[first:]):
        raise ValueError("Opening after a submitted step")
    phases = ["before", "closed", "connected"]
    if ([e["phase"] for e in views] != phases[:len(views)] or
            any(type(e["same"]) is not bool for e in views) or
            any(not e["same"] for e in views[:-1]) or len(ready) > 1):
        raise ValueError("Invalid opening sequence")
    if ready and (len(views) != 3 or not views[-1]["same"] or early.index(views[-1]) > early.index(ready[0])):
        raise ValueError("Invalid context transition")
    if views and not ready and first < len(events):
        raise ValueError("Input without renewed authority")
    prefix = early[:early.index(views[0])] if views else early
    before = [category(e["status"]) for e in prefix if e["type"] == "refused"]
    kinds = [e["type"] for e in prefix]
    if "desktop" not in kinds:
        start = "setup"
    elif first < len(events) and not views:
        start = "posted"
    elif "focus.defer" in kinds:
        start = "focus_review"
    elif before:
        start = before[-1]
    elif "no_call" in kinds:
        start = "idle"
    else:
        start = "other"
    if views and (start != category(views[0]["reason"]) or "focus.defer" in kinds):
        raise ValueError("Unattributed opening")
    if ready:
        end = early.index(ready[0])
        retired = early[:early.index(views[1])]
        calls = [e["id"] for e in retired if e["type"] in ("tool_call", "argument.rejected")]
        if (len(set(calls)) != len(calls) or
                any(sorted(calls) != sorted(e["id"] for e in retired if e["type"] == kind)
                    for kind in ("tool_result", "tool.applied"))):
            raise ValueError("Unsettled call on context change")
        if not any(e["type"] == "closed" and e.get("errors") == 0 for e in retired):
            raise ValueError("Missing old connection close")
        if not any(e["type"] == "ready" for e in early[len(retired):end]):
            raise ValueError("Missing replacement connection")
        tail = early[end+1:]
        if first < len(events):
            # Every input, including keyboard, needs a live match on its
            # current image after the last model unit on the new context.
            markers = [e for e in tail if e["type"] in ("pointer.checked", "unit.done")]
            if (not any(e["type"] == "tool_call" for e in tail)
                    or not any(e["type"] == "unit.done" for e in markers)
                    or markers[-1]["type"] != "pointer.checked" or markers[-1]["same"] is not True):
                raise ValueError("No final opening view check")
    else:
        tail = []
    return dict(start=start, refusals=len(before), idle=kinds.count("no_call"),
                fresh_checks=len(views), renewed=int(bool(ready)),
                reopen_ms=ready[0]["elapsed_ms"] if ready else None,
                new_proposals=sum(e["type"] == "tool_call" for e in tail),
                new_refusals=sum(e["type"] == "refused" for e in tail),
                posted=int(first < len(events)), leading_waits=len(leading), leading_wait_ms=sum(leading),
                **{key: stats[key] for key in (
                    "input_steps", "changed_input_steps", "desktop_to_first_input_ms",
                    "proposals", "results", "applied", "retired", "status", "steps", "reward")})


def rows(root, through=None):
    plan = json.loads((root / "plan.json").read_bytes())
    keys = plan["order"]
    if through is not None and not 1 <= through <= len(keys):
        raise ValueError("Prefix outside batch")
    for i, key in enumerate(keys[:through], 1):
        folder = root / f"{i:03}"
        outcome = read_row(folder, key, plan["review"][key], plan["profile"])
        if outcome["status"] == "blocked":
            raise ValueError("Blocked assignment has no observation trace")
        with (folder / "events.jsonl").open() as stream:
            yield dict(trial=i, **audit(list(map(json.loads, stream))))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("batch", type=Path)
    parser.add_argument("--through", type=int)
    args = parser.parse_args()
    records = list(rows(args.batch, args.through))
    out = csv.DictWriter(sys.stdout, fieldnames=list(records[0]), lineterminator="\n")
    out.writeheader()
    out.writerows(records)
