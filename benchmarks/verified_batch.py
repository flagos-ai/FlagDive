"""Operator only. Freeze one assignment per row, never retry an existing trial."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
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


def run(cases, root, plan, execute, through=None):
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("upstream", type=Path)
    parser.add_argument("--full", action="store_true")
    parser.add_argument("--slices", choices=("1", "4", "9"), default="1")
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
    if not args.review and not args.out:
        for key in keys:
            print(key, "pending", sep="\t")
        return
    if not args.review or not args.out:
        parser.error("Use --review and --out together")
    choices = decisions(keys, args.review.read_text())
    cmd = ["node", str(ACTOR)]

    def profile():
        return json.loads(subprocess.check_output(cmd + ["--profile", args.slices]))

    digest = hashlib.sha256()
    for key in keys:
        digest.update((args.upstream / "evaluation_examples" / "examples" / (key+".json")).read_bytes())
    plan = dict(revision=osworld.REV, specs=digest.hexdigest(), full=args.full, order=keys,
                review=choices, profile=profile())
    if plan["profile"].get("timeoutAudit") and "run" in choices.values():
        parser.error("Timeout audit requires isolated guests for every runnable assignment")

    def execute(key, folder):
        if profile() != plan["profile"]:
            raise ValueError("Actor changed during the run")
        private = ["--isolated"] if choices[key] == "isolated" else []
        invocation = cmd + (["--full"] if args.full else []) + private + [key, str(folder), args.slices]
        # A controller failure stops dispatch. On resume the existing outcome
        # must reconcile with its event log or remain unresolved.
        subprocess.run(invocation, check=True, stdout=subprocess.DEVNULL)

    result = run(cases, args.out, plan, execute, args.through)
    if result is not None:
        print(json.dumps(result))


if __name__ == "__main__":
    main()
