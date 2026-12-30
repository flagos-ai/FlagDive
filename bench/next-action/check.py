"""Text-only sanity checks on a private decision socket. Never sends desktop input."""

import argparse
import json
import socket
import statistics
import time
import uuid
from pathlib import Path


def check(name, endpoint, state, criteria):
    request = dict(id=str(uuid.uuid4()), model=name, state=state, criteria=criteria)
    start = time.monotonic()
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(5)
        client.connect(endpoint)
        client.sendall(json.dumps(request, ensure_ascii=False).encode() + b"\n")
        response = json.loads(client.makefile("rb").readline(2049))
    if (
        response["id"] != request["id"]
        or response["model"] != name
        or response["choice"] not in criteria
    ):
        raise ValueError("Unmatched decision")
    return (
        response["choice"],
        response["inference_ms"],
        round(1000 * (time.monotonic() - start)),
    )


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("model", choices=["bison", "glide"])
    cli.add_argument("socket")
    args = cli.parse_args()
    directory = Path(__file__).parent
    options = (directory / "prompt.txt").read_text().strip().splitlines()[1:]
    criteria = {s[0]: s[2:] for s in options}
    samples = json.loads((directory / "cases.json").read_text())
    results = []
    for key, answer, state in samples:
        choice, inference, elapsed = check(args.model, args.socket, state, criteria)
        results.append(
            dict(
                case=key,
                correct=answer == choice,
                choice=choice,
                inference_ms=inference,
                elapsed_ms=elapsed,
            )
        )
    print(
        json.dumps(
            dict(
                model=args.model,
                correct=sum(r["correct"] for r in results),
                n=len(results),
                median_ms=statistics.median(r["elapsed_ms"] for r in results),
                results=results,
            ),
            indent=2,
        )
    )
