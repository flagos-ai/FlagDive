"""Single-use operator for the full Arena cohort. No score feedback or retries."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess

if __package__:
    from . import arena, arena_trace
else:
    import arena
    import arena_trace

ACTOR = Path(__file__).resolve().with_name("run.cjs")


def plan(service, track, prompts):
    # Operator evidence only. None of the digests is sent to the actor.
    lobbies = {}
    for line in prompts.read_text().splitlines():
        code, task, digest = line.split()
        arena.require(code not in lobbies and arena.TASKS.get(code) == task and
                      re.fullmatch("[0-9a-f]{64}", digest), "Invalid preflight row")
        lobbies[code] = digest
    arena.require(lobbies.keys() == arena.TASKS.keys(), "Incomplete preflight")
    profile = json.loads(subprocess.check_output(["node", ACTOR, "--profile", service, track]))
    arena.fields(profile["config"], service=service, track=track, policy="uniform", seconds=600)
    arena.require(profile["config"].get("source") in ("browser", "display") and
                  re.fullmatch("[0-9a-f]{64}", profile.get("controls_sha256", "")), "Incomplete live profile")
    return dict(order=list(arena.TASKS), lobbies=lobbies, **profile)


def write(path, value):
    with path.open("x") as stream:
        print(json.dumps(value, sort_keys=True), file=stream)


def review(folder, spec):
    """Join an attempt to its own export, even for a failed browser or drain."""
    code = folder.name
    with (folder / "events.jsonl").open() as stream:
        events = list(map(json.loads, stream))
    arena.require(bool(events), "Empty attempt")
    arena.fields(events[0], type="trial", code=code, content=spec["content"], **spec["config"])
    arena.fields(events[-1], type="result", code=code)
    # The first cohort format predates the selectable frame source.
    if "source" in events[0] or "controls_sha256" in spec:
        expected = spec.get("controls_sha256")
        controls = [e.get("sha256") for e in events if e["type"] == "controls"]
        arena.require(spec["config"].get("source") in ("browser", "display") and
                      isinstance(expected, str) and re.fullmatch("[0-9a-f]{64}", expected)
                      and controls == [expected], "Live control profile differs from preflight")
    file = folder / "entry.json"
    entry = json.loads(file.read_text()) if file.exists() else None
    data = arena_trace.metrics(events, entry)
    lobbies = [e.get("prompt_sha256") for e in events if e["type"] == "lobby"]
    if lobbies:
        arena.require(lobbies == [spec["lobbies"][code]], "Prompt differs from preflight")
    # An export and a clean actuator shutdown are independent observations.
    # Require the original audio clock, not just the right number of images.
    ready = [e for e in events if e["type"] == "ready"]
    if ready:
        arena.require(len(ready) == 1, "Extra model session")
        arena.fields(ready[0], input_hz=16000, video_hz=10, unit_ms=1000, model=spec["config"]["model"])
    ends = [e.get("samples") for e in events if e["type"] == "session.done"]
    units = [(e.get("index"), e.get("start_ms")) for e in events if e["type"] == "unit.done"]
    data["complete"] = bool(lobbies and ready and events[-1].get("status") == 0
                            and data["ending"] in {"terminal", "finish", "budget"}
                            and all(type(idx) is int and type(ms) is int and (idx, ms) == (i, i*1000)
                                    for i, (idx, ms) in enumerate(units))
                            and ends == [data["units"] * 16000] and data["source_slots"] == data["frames"])
    return data, entry


def audit(root):
    spec = json.loads((root / "plan.json").read_text())
    arena.fields(spec, order=list(arena.TASKS))
    entries, attempts = [], []
    for code in spec["order"]:
        data, entry = review(root / code, spec)
        status = json.loads((root / (code + ".exit")).read_text())
        arena.require(type(status) is int and status in (0, 1), "Unknown exit status")
        clean = (status == 0 and data["complete"] and data["export_status"] == "validated" and data["media_drained"]
                 and not any(data[k] for k in ("posting_unknown", "after_cutoff", "conflicting_posts")))
        attempts.append(dict(task=code, status=status, export=data["export_status"], complete=data["complete"],
                             drained=data["media_drained"], accepted=bool(clean)))
        if clean:
            entries.append(entry)
    # Never aggregate a subset, even if the missing tasks are outside the audio group.
    score = arena.aggregate(entries) if len(entries) == len(arena.TASKS) else None
    return dict(attempts=attempts, score=score)


def launch(root, service, track, prompts):
    guest = os.environ.get("FD_GUEST", "")
    arena.require(os.path.isabs(guest) and Path(guest).is_file() and os.access(guest, os.X_OK),
                  "Set FD_GUEST to the guest launcher")
    spec = plan(service, track, prompts)
    root.mkdir(mode=0o700)
    write(root / "plan.json", spec)
    env = dict(os.environ, FD_ARENA_ACTOR=spec["config"]["actor_sha256"])
    for code in spec["order"]:
        folder = root / code
        if (root / "stop").exists():
            return
        print(code, "start", flush=True)
        with (root / (code + ".console")).open("xb") as log:
            status = subprocess.run(["node", ACTOR, code, folder, service, "600", track],
                                    env=env, stdout=log, stderr=subprocess.STDOUT).returncode
        write(root / (code + ".exit"), status)
        print(code, "exit", status, flush=True)
        if (root / "stop").exists() or (folder / "stop").exists():
            return
        arena.require(status in (0, 1), "Actor interrupted")
        data, _ = review(folder, spec)
        arena.require(data["ending"] != "operator", "Operator stopped")
    report = audit(root)
    write(root / "audit.json", report)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--audit", action="store_true")
    parser.add_argument("--prompts", type=Path, help="Redirected output of arena.py --preflight")
    parser.add_argument("--service", choices=("upstream", "patched"))
    parser.add_argument("--track", choices=("solo", "owl4b"))
    args = parser.parse_args()
    if args.audit:
        if args.service or args.track or args.prompts:
            parser.error("An audit uses only the stored profile")
        result = audit(args.root)
    else:
        if not args.service or not args.track or not args.prompts:
            parser.error("Specify --service, --track and --prompts")
        result = launch(args.root, args.service, args.track, args.prompts)
    print(json.dumps(result, sort_keys=True))
    if not result or result["score"] is None:
        raise SystemExit(1)
