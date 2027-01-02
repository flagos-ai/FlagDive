"""Join private decoder counters and client observations offline. No actor imports."""
from collections import Counter
import json
import re


def index(records):
    """Tensor-parallel workers may emit identical reports. Never vote on disagreements."""
    keys = "unit applied no_action starts ends aborts budget parsed".split()
    seen = {}
    for r in records:
        if (set(r) != {*keys, "session", "pending"} or type(r["pending"]) is not bool
                or not re.fullmatch("[0-9a-f]{16}", r["session"])
                or any(type(r[k]) is not int or r[k] < 0 for k in keys)):
            raise ValueError("Invalid FC counter")
        key = r["session"], r["unit"]
        if seen.setdefault(key, r) != r:
            raise ValueError("Conflicting FC counters")
    return seen


def audit(units, server):
    """Classify at observed boundaries. A call may have started before the ACK."""
    stats = Counter()
    last = {}
    challenged = set()
    if not units:
        raise ValueError("Empty trace")
    for u in units:
        session = u["session"]
        k = session, u["unit"]
        prev = last.get(session)
        if u["unit"] != (prev["unit"] + 1 if prev else 0) or k not in server:
            raise ValueError("Unpaired or out-of-order unit")
        r = server[k]
        last[session] = r
        stats["units"] += 1
        stats["parsed"] += r["parsed"]
        stats["wire"] += u["wire"]
        stats["wire_mismatch"] += int(r["parsed"] != u["wire"])
        stats["ack_mismatch"] += int(r["applied"] != u["applied"])
        stats["multi"] += int(r["parsed"] > 1)
        stats["partial"] += int(r["pending"])
        stats["partial_after_call"] += int(r["pending"] and r["parsed"] > 0)
        if u.get("challenged"):
            challenged.add(k)
            stats["challenges"] += 1
            if (prev and prev["pending"] and r["starts"] == 0 and r["ends"] == 1
                    and r["parsed"] == u["wire"] == 1 and not r["aborts"] and r["applied"]):
                stats["continued_before_ack"] += 1
        if not u.get("reserved"):
            continue
        stats["reserved"] += 1
        if ((session, u["unit"] - 1) not in challenged
                or not r["applied"] or r["applied"] != u["applied"]):
            outcome = "unconfirmed"
        elif u["wire"] != r["parsed"]:
            outcome = "wire_gap"
        elif u["proposals"]:
            outcome = "dispatched"
        elif u["wire"]:
            outcome = "not_dispatched"
        elif r["ends"]:
            outcome = "closed_unparsed"
        elif r["aborts"]:
            outcome = "aborted"
        elif r["pending"] or r["budget"]:
            outcome = "unfinished"
        elif r["no_action"] and not r["starts"]:
            outcome = "no_action"
        else:
            outcome = "other"
        stats["reserve_" + outcome] += 1
    return stats


if __name__ == "__main__":
    from argparse import ArgumentParser
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("server", type=open)
    parser.add_argument("clients", nargs="+")
    args = parser.parse_args()
    server = index(map(json.loads, args.server))
    total = Counter()
    used = set()
    for path in args.clients:
        with open(path) as stream:
            units = json.load(stream)["slots"]
        sessions = {u["session"] for u in units}
        if not sessions or used & sessions:
            raise ValueError("Empty trial or reused session")
        used.update(sessions)
        total.update(audit(units, server))
    print(json.dumps(dict(total), sort_keys=True))
