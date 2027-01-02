"""Operator only. Freeze one assignment per row, never retry an existing trial."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

if __package__:
    from . import osworld
else:
    import osworld


ACTOR = Path(__file__).with_name("verified.cjs")
BLOCKS = {"account", "network", "external_action", "missing_fixture", "permission"}
RUN = {"run", "isolated"}


def order(cases):
    keys = [domain + "/" + uid for domain, ids in cases.items() for uid in ids]
    return sorted(keys, key=lambda k: hashlib.sha256((osworld.SEED + "/order/" + k).encode()).digest())


def decisions(keys, review):
    selection = {}
    for row in review.splitlines():
        key, value = row.split()
        if key in selection or value not in BLOCKS | RUN:
            raise ValueError("Duplicate or unreviewed assignment")
        selection[key] = value
    if set(selection) != set(keys):
        raise ValueError("Review must cover the exact assignment set")
    return selection


def write(path, obj):
    with path.open("x") as out:
        print(json.dumps(obj, sort_keys=True), file=out)


def read_row(folder, key, decision, profile):
    path = folder / "outcome.json"
    if not path.is_file():
        raise ValueError("Unresolved trial in " + folder.name + ". Inspect it before continuing.")
    row = json.loads(path.read_text())
    domain, uid = key.split("/")
    osworld.results({domain: [uid]}, [row])
    if row["profile"] != profile or (decision in RUN) == (row["status"] == "blocked"):
        raise ValueError("Unexpected profile or assignment disposition")
    if decision not in RUN:
        if row.get("reason") != decision or row["steps"]:
            raise ValueError("Unexpected block record")
    else:
        if row.get("guest_network") != ("internal" if decision == "isolated" else "user"):
            raise ValueError("Unexpected guest network")
        with (folder / "events.jsonl").open() as stream:
            results = [e for e in map(json.loads, stream) if e["type"] == "result"]
        if len(results) != 1 or {k:v for k,v in results[0].items() if k not in ("type","ms")} != row:
            raise ValueError("Outcome disagrees with the actor's final event")
    return row


def check_isolation(profile, review):
    if profile.get("timeoutAudit") and "run" in review.values():
        raise ValueError("Timeout audit requires isolated guests for every runnable assignment")


def run(cases, root, plan, execute, through=None):
    check_isolation(plan["profile"], plan["review"])
    keys = order(cases)
    if through is not None and not 1 <= through <= len(keys):
        raise ValueError("Assignment boundary outside cohort")
    # Use a single writer even if two operators resume the same directory.
    root.mkdir(mode=0o700, exist_ok=True)
    with (root / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        pinned = root / "plan.json"
        if not pinned.exists():
            if any(p.name != ".lock" for p in root.iterdir()):
                raise ValueError("Expected a new batch directory")
            write(pinned, plan)
        if json.loads(pinned.read_text()) != plan:
            raise ValueError("Cohort, operator, actor or review changed")
        rows = []
        for n, key in enumerate(keys, 1):
            if through is not None and n > through:
                return None
            folder = root / f"{n:03d}"
            decision = plan["review"][key]
            if not folder.exists():
                if (root / "stop").exists():
                    return None
                if decision in RUN:
                    execute(key, folder)
                else:
                    folder.mkdir(mode=0o700)
                    domain, uid = key.split("/")
                    write(folder / "outcome.json", dict(domain=domain, id=uid, status="blocked",
                          reward=0, steps=0, reason=decision, profile=plan["profile"]))
            row = read_row(folder, key, decision, plan["profile"])
            rows.append(row)
            print(n, len(keys), row["status"], row["steps"], flush=True)
        result = osworld.results(cases, rows)
        result["guest_networks"] = {}
        for row in rows:
            group = result["guest_networks"].setdefault(
                row.get("guest_network", "blocked"), dict(assigned=0, evaluated=0, passed=0))
            group["assigned"] += 1
            group["evaluated"] += row["status"] == "evaluated"
            group["passed"] += row["reward"] == 1
        report = root / "outcomes.jsonl"
        content = "".join(json.dumps(row, sort_keys=True) + "\n" for row in rows)
        if not report.exists():
            with report.open("x") as out:
                out.write(content)
        if report.read_text() != content:
            raise ValueError("Prior report disagrees with trial records")
        return result


def audit_pair(cases, shared, folders):
    """Read two closed batches. Never create a report, start an actor or resume a trial."""
    keys = order(cases)
    if len(folders) != 2 or shared["order"] != keys:
        raise ValueError("Expected solo and assisted batches in frozen order")
    common = None
    tracks = {}
    passes = []
    for track, folder in zip(("solo", "owl4b"), folders):
        plan = json.loads((folder / "plan.json").read_text())
        profile = plan.pop("profile")
        if plan != shared or profile.get("track") != track:
            raise ValueError("Different plan or wrong track")
        check_isolation(profile, shared["review"])
        settings = dict(profile)
        del settings["track"]
        actor = settings.pop("actorHash")
        if not all(isinstance(h, str) and re.fullmatch("[a-f0-9]{64}", h)
                   for h in (actor, settings.get("operatorHash"))):
            raise ValueError("Expected actor and operator fingerprints")
        if common is not None and settings != common:
            raise ValueError("Different operator or runtime settings")
        common = settings
        rows = [read_row(folder / f"{i:03d}", key, shared["review"][key], profile)
                for i, key in enumerate(keys, 1)]
        report = (folder / "outcomes.jsonl").read_text().splitlines()
        if rows != [json.loads(line) for line in report]:
            raise ValueError("Report and original assignments disagree")
        summary = osworld.results(cases, rows)
        tracks[track] = dict(actorHash=actor, passed=summary["passed"], strict=summary["strict"],
                             evaluated=len(rows) - len(summary["unevaluated"]))
        passes.append({i for i, row in enumerate(rows) if row["reward"] == 1})
    solo, assisted = passes
    return dict(assigned=len(keys), tracks=tracks, both=len(solo & assisted),
                solo_only=len(solo - assisted), assisted_only=len(assisted - solo),
                neither=len(keys) - len(solo | assisted))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("upstream", type=Path)
    parser.add_argument("--full", action="store_true")
    parser.add_argument("--slices", choices=("1", "4", "9"))
    parser.add_argument("--audit-pair", type=Path, nargs=2, metavar=("SOLO", "OWL4B"),
                        help="Read completed reports against the same --review without starting a guest")
    parser.add_argument("--review", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--through", type=int, help="Pause after this one-based assignment without scoring a partial cohort")
    args = parser.parse_args()
    os.umask(0o077)
    cases = osworld.cohort(args.upstream)
    if not args.full:
        cases = osworld.pilot(cases)
        if cases != json.loads(ACTOR.with_name("pilot50.json").read_text()):
            raise ValueError("Pilot drift")
    keys = order(cases)
    if args.audit_pair:
        if not args.review or args.out or args.through is not None or args.slices:
            parser.error("--audit-pair requires --review and cannot use --out, --through or --slices")
    elif not args.review and not args.out:
        for key in keys:
            print(key, "pending", sep="\t")
        return
    elif not args.review or not args.out:
        parser.error("Use --review and --out together")
    choices = decisions(keys, args.review.read_text())
    digest = hashlib.sha256()
    for key in keys:
        digest.update((args.upstream / "evaluation_examples" / "examples" / (key+".json")).read_bytes())
    plan = dict(revision=osworld.REV, specs=digest.hexdigest(), full=args.full, order=keys,
                review=choices)
    if args.audit_pair:
        print(json.dumps(audit_pair(cases, plan, args.audit_pair)))
        return
    cmd = ["node", str(ACTOR)]
    slices = args.slices or "1"

    def profile():
        return json.loads(subprocess.check_output(cmd + ["--profile", slices]))

    plan["profile"] = profile()

    def execute(key, folder):
        if profile() != plan["profile"]:
            raise ValueError("Actor changed during the run")
        private = ["--isolated"] if choices[key] == "isolated" else []
        invocation = cmd + (["--full"] if args.full else []) + private + [key, str(folder), slices]
        # A controller failure stops dispatch. On resume the existing outcome
        # must reconcile with its event log or remain unresolved.
        subprocess.run(invocation, check=True, stdout=subprocess.DEVNULL)

    result = run(cases, args.out, plan, execute, args.through)
    if result is not None:
        print(json.dumps(result))


if __name__ == "__main__":
    main()
