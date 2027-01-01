"""Supplementary prior-exposure breakdown. No interface to the actor."""
import argparse
import json
from pathlib import Path
import re

if __package__:
    from . import arena, osworld
else:
    import arena
    import osworld


def breakdown(values, prior):
    seen = set(prior)
    if len(seen) != len(prior) or not seen < set(values) or not seen:
        raise ValueError("Expected two disjoint nonempty groups and known IDs")
    def summary(ids):
        return {"n": len(ids), "sum": sum(values[i] for i in ids),
                "mean": sum(values[i] for i in ids) / len(ids)}
    return {"all": summary(values), "prior_runs": summary(seen),
            "no_prior_run_recorded": summary(values.keys() - seen)}


def summarize(kind, rows, prior):
    # First require the original complete cohort, including errors and zeros.
    if kind == "arena":
        official = arena.aggregate(rows)
        values = official["tasks"]
    elif kind == "osworld":
        cases = json.loads(Path(__file__).with_name("pilot50.json").read_text())
        official = osworld.results(cases, rows)
        if not re.fullmatch("[0-9a-f]{64}", (official["profile"] or {}).get("actorHash", "")):
            raise ValueError("Missing screenshot actor fingerprint")
        values = {r["domain"] + "/" + r["id"]: int(r["reward"] == 1) for r in rows}
    else:
        raise ValueError("Unknown cohort")
    return dict(official=official, exposure=breakdown(values, prior[kind]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=("arena", "osworld"))
    parser.add_argument("files", type=Path, nargs="+")
    args = parser.parse_args()
    prior = json.loads(Path(__file__).with_name("exposure.json").read_text())
    if args.kind == "arena":
        rows = [json.loads(f.read_bytes()) for f in args.files]
    else:
        rows = [json.loads(line) for f in args.files for line in f.read_text().splitlines()]
    print(json.dumps(summarize(args.kind, rows, prior), indent=2))
