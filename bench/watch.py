"""Passive macOS trial recorder. No screenshots, input events or automatic grading.

Run python3 -B bench/watch.py "$trial" and wait for ready in $trial/observe.jsonl.
Create "$trial/start" at submission. Create "$trial/stop" when the agent stops,
or let the recorder stop automatically after 90 seconds. Use a fresh trial each time.
With --preroll N, create start up to N seconds early and save the actual submission
as {"unix_ms": ...} in submit.json for summarize.py.
"""
import argparse
import os
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("trial", type=Path)
parser.add_argument("--seconds", type=int, default=90, help="recording limit, 1–90 seconds")
parser.add_argument("--preroll", type=int, default=0, help="extra recording time, 0–90 seconds")
args = parser.parse_args()
if not 1 <= args.seconds <= 90:
    parser.error("limit must be 1–90 seconds")
if not 0 <= args.preroll <= 90:
    parser.error("preroll must be 0–90 seconds")
trial = args.trial.resolve(strict=True)
target = trial / "Bench.txt"
if (target.is_symlink() or not target.is_file() or target.stat().st_size != 10
        or target.read_bytes() != b"TEST-START"):
    parser.error("expected a fresh Bench.txt with exact content TEST-START")
if any(os.path.lexists(trial / name) for name in ("start", "stop", "observe.jsonl")):
    parser.error("old signals or log found, use a new trial")
source = Path(__file__).resolve().with_name("observe.swift")
os.umask(0o077)
with (trial / "observe.jsonl").open("xb") as log:
    os.dup2(log.fileno(), 1)
    os.execv("/usr/bin/swift", ["swift", str(source), str(trial), str(args.seconds + args.preroll)])
