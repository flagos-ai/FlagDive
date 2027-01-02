"""Freeze the Verified cohort before any trials. Never load a judge into the actor."""
import argparse
import hashlib
import json
import math
from pathlib import Path

REV = "d8fa07996d58e6d0b88932502716d91b6feb3f6a"
MANIFEST = "9270c11fe809eb4c4e35a78a47cdb50717ea76557c1b9164c183e8e8b8d9ce91"
SEED = "FlagDive/goal1/pilot-v1"


def cohort(root):
    base = root / "evaluation_examples"
    raw = (base / "test_nogdrive.json").read_bytes()
    if hashlib.sha256(raw).hexdigest() != MANIFEST:
        raise ValueError("Use OSWorld test_nogdrive.json at " + REV)
    cases = json.loads(raw)
    ids = [uid for domain in cases.values() for uid in domain]
    if len(set(ids)) != 360 or len(ids) != 360:
        raise ValueError("Expected 360 distinct cases")
    for domain, tasks in cases.items():
        for uid in tasks:
            spec = json.loads((base / "examples" / domain / (uid + ".json")).read_bytes())
            if spec["id"] != uid or not spec["instruction"] or not spec["evaluator"]:
                raise ValueError("Missing task metadata for " + uid)
    return cases


def pilot(cases, n=50):
    """Hamilton quotas with domain-name ties, then stable, content-blind sampling."""
    total = sum(map(len, cases.values()))
    if not 0 < n <= total:
        raise ValueError("Invalid sample size")
    quota = {d: len(ids)*n//total for d, ids in cases.items()}
    order = sorted(cases, key=lambda d: (-(len(cases[d])*n % total), d))
    for domain in order[:n - sum(quota.values())]:
        quota[domain] += 1

    def select(d):
        def key(uid):
            return hashlib.sha256(f"{SEED}/{d}/{uid}".encode()).digest()
        return sorted(cases[d], key=key)[:quota[d]]
    return {d: select(d) for d in sorted(cases) if quota[d]}


def results(cases, rows):
    """Exactly one attempt per assigned task. Partial rewards never count as passes."""
    pending = {(d, uid) for d, ids in cases.items() for uid in ids}
    total, passed, failed, reward = len(pending), 0, [], 0.
    profile = None
    for row in rows:
        current = row.get("profile", {})
        if not isinstance(current, dict) or (profile is not None and profile != current):
            raise ValueError("Mixed OSWorld profiles")
        profile = current
        pair = row["domain"], row["id"]
        if pair not in pending:
            raise ValueError(f"Duplicate or unassigned trial {pair}")
        pending.remove(pair)
        value, steps = row["reward"], row["steps"]
        if (current.get("timeoutAudit") and row["status"] != "blocked" and
                row.get("guest_network") != "internal"):
            raise ValueError("Timeout audit requires an isolated guest")
        if "timeout_check" in row:
            check = row["timeout_check"]
            if (row["status"] != "timeout" or not steps or row.get("guest_network") != "internal" or
                    current.get("timeoutAudit") is not True or
                    not (check == "error" or type(check) in (int, float) and 0 <= check <= 1)):
                raise ValueError("Invalid timeout audit")
        if type(steps) is not int or not 0 <= steps <= 30:
            raise ValueError("Invalid step count")
        if type(value) not in (float, int) or not math.isfinite(value) or not 0 <= value <= 1:
            raise ValueError("Invalid reward")
        if row["status"] != "evaluated":
            if value != 0 or row["status"] not in ("blocked", "error", "timeout"):
                raise ValueError("Invalid unevaluated trial")
            failed.append(pair)
        reward += value
        passed += value == 1
    if pending or not total:
        raise ValueError(f"Incomplete cohort ({len(pending)} missing)")
    return dict(profile=profile or None, passed=passed, assigned=total, strict=passed/total, mean_reward=reward/total,
                unevaluated=failed, fully_evaluated=not failed)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--full", action="store_true")
    parser.add_argument("--score", type=Path, help="JSONL, one outcome per assignment")
    args = parser.parse_args()
    selected = cohort(args.root)
    if not args.full:
        selected = pilot(selected)
    output = selected
    if args.score:
        with args.score.open() as rows:
            output = results(selected, map(json.loads, rows))
    print(json.dumps(output, indent=2, sort_keys=True))
