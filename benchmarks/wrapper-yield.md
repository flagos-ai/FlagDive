# Do tool wrappers run ahead of their results?

A desktop diagnostic for [#6](https://github.com/flagos-ai/FlagDive/issues/6).
Keep the ordinary sampler as the default. Forcing a pause after a complete
wrapper removed a measurable source of premature calls. The pause alone
produced **zero correct files** and one false completion.

## What happened after a refusal

In the reference arm, all 17 withheld finish calls closed a wrapper that
was already open when the preceding unit ended. The finish could use
later tokens, but the wrapper started before the preceding result was
consumed. A complete call arriving after an ACK is insufficient evidence
that the model started a fresh decision after that ACK.

For all 17 reserved follow-up observations the worker consumed the
result, emitted an explicit no-action marker and parsed no new call.
The client received no call and dispatched none. This locates the gap
upstream of delivery for those observations. It cannot tell us why that
token was chosen or classify older runs without worker counters.

With the experimental worker, a completed tool wrapper ends the
non-spoken portion at the next legal draw. There is no forced action,
parser repair, extra inference model or replay. An unfinished wrapper
can span units. One wrapper could still contain several functions.

## Experiment

Use the [60 rows](wrapper-yield.csv) in file order. Each arm ran on
the same 20 new seeds with identical initial screenshot digests per
triplet. Arm order was fixed, without interleaving. Time, worker restarts
and sampling variation remain potential confounds. Each row is one fresh
assignment. Internal reconnects and reviews consume the same trial.

| Arm | Worker | Controller | Mode |
| --- | --- | --- | --- |
| base | constrained FC + result receipts + counters | [7fb5289](https://github.com/lvyufeng/FlagDive-fork/tree/7fb5289) | reserve |
| yield | base plus opt-in wrapper boundary | 7fb5289 | reserve |
| resume | same worker as yield | [6952dc7](https://github.com/lvyufeng/FlagDive-fork/tree/6952dc7) | resume |

The last arm checks the live pixels after a focus review. On a match,
the reopened session also receives the intended field category and
a reminder to reassess focus. A fresh proposal must pass the normal
guards. No draft text, pointer, deferred action or grant is carried over.
The comparison includes both the extra view check and the prompt change.

This uses a Chinese text goal and real Chromium and Mousepad windows on
an isolated 1920 × 1080 X11 seat. The requested number and position vary.
The agent sees screen images and uses the restricted seat through Pi.
Only MiniCPM-o 5.5 is used, including for the separate visual focus read.
No AX, DOM, OCR output, clipboard transfer, GUI locator, M4 or second
decision model. The operator grants at most eight steps and withholds
the target values until after revocation. A correct file contains
exactly the requested five digits with an optional trailing LF. The
judge reads the bytes from disk 250 ms after revocation.

Each native 1,000 ms unit uses a screenshot with silence and a four-slice
setting. This does not measure continuous 10 FPS capture or live speech.
These are development diagnostics, excluded from OSWorld-Verified,
Skydive-Arena and voice scores.

## Results

| Per 20 trials | base | yield | resume |
| --- | ---: | ---: | ---: |
| Correct saved bytes | 0 | 0 | 2 |
| Empty files | 20 | 20 | 18 |
| Trials with a typing event | 0 | 0 | 3 |
| False DONE / all DONE | 0/0 | 1/1 | 0/1 |
| Trials reaching the eight-step cap | 1 | 13 | 9 |
| Operator vetoes | 0 | 2 | 4 |
| Clicks | 42 | 137 | 105 |
| Blocked clipboard requests | 50 | 19 | 0 |
| Focus inspections | 22 | 56 | 55 |
| Logical sessions | 64 | 132 | 130 |
| Audited units | 220 | 517 | 495 |
| Units with multiple parsed calls | 96 | 0 | 0 |
| Units with an open wrapper after a parsed call | 108 | 0 | 0 |
| Parsed calls / received | 314/314 | 313/313 | 255/255 |
| Retired calls | 44 | 29 | 7 |
| Result receipts observed | 270 | 284 | 248 |
| Units with a receipt count mismatch | 0 | 0 | 0 |

All 882 parsed calls were observed at the client. These include reviews
and retired calls. The count does not imply that all of them should
execute. None of the 1,232 paired units had a parsed/wire count mismatch.
The private dump also contained 33 units from eight sessions outside
the 60 assigned traces, including warmups. They are excluded throughout.

| Milliseconds, P50 / nearest-rank P95 (n) | base | yield | resume |
| --- | ---: | ---: | ---: |
| First accepted input | 869.5 / 1011 (20) | 793.5 / 911 (20) | 771 / 914 (20) |
| First changed image | 5143.5 / 5259 (4) | 2637 / 3141 (20) | 2589 / 2943 (19) |
| Elapsed through drain | 3175.5 / 19344 (20) | 17136 / 23627 (20) | 18420.5 / 24489 (20) |
| Elapsed for exact files | — | — | 15654.5 / 22568 (2) |

Times start after receiving the initial screenshot, before connecting
the actor. First input uses the send time of an accepted nonterminal
input, excluding WAIT. Image change is the first observed JPEG difference
after input and may be a focus change alone. Elapsed includes session
drain and excludes the final judge. The base arm often stopped early.
A shorter failed run has no completion latency.

The yield arm reached more visible changes but spent its additional
steps mostly clicking. Pair 12 returned DONE with an empty file.
In resume, 55/55 live views matched, but the independent role estimate
agreed with the proposed destination only 24 times. We have no ground
truth for which estimate was wrong. The two saved files were pairs
3 and 11. Pair 3 reached the cap without DONE. Pair 14 typed at step
eight and the file remained empty. The other 17 trials never posted
typing. No result was repaired or rerun to replace a failure.

Retain this as a negative result for the sampler alone. Two correct
files in a single restricted task do not establish a general benefit
from role continuity. A next test should measure whether focus conflicts
and repeated clicks predict failure across other applications before
changing the default. No task name, benchmark identity, answer,
coordinates or action sequence enters the sampler.

## Reproduction and audit

Use the [isolated controller and seat setup](https://github.com/lvyufeng/FlagDive-fork/blob/6952dc7/benchmarks/cold-recovery.md#reproduction)
from [#38](https://github.com/flagos-ai/FlagDive/pull/38). Apply its
[offline counters](https://github.com/lvyufeng/FlagDive-fork/blob/7fb5289/deploy/sglang-omni/README.md#optional-offline-call-counters)
to both disposable workers. Follow the [worker instructions](../deploy/sglang-omni/README.md#optional-experiment-with-a-closed-tool-wrapper)
only for the last two arms. Check the grant at warmup, use a fresh seat
per row and retain all failed trials. Run at the listed controller commits
with the seat launcher configured, substituting the row's seed, city and
the mode above. Never pass expected values or previous trace data.

```sh
FD_TRACE_SLOTS=1 node tests/x11-transfer.cjs "$SEED" "$CITY" "$MODE" seat > "$TRIAL"
python3 -B benchmarks/slot_audit.py "$PRIVATE_COUNTERS" "$TRIAL"
```

Two matching worker rank reports count once for every session/unit.
The per-unit audit includes focus reads and calls seen during drain.
The primary actor's accepted calls and applied results are a narrower
scope. For the first base assignment the offline check mixed these two
scopes. We retained that run, corrected the check and continued with the
remaining 19 assignments. Warmups are excluded. No private session
keys, images, tool arguments or raw server logs are published.

In the CSV, `posts` includes waits and terminal decisions, `failures`
records guard events and `veto` records a final operator rejection.
`multi` counts units with multiple parsed calls and `partial_after_call`
counts units ending with an open wrapper after a parsed call.
`agreed` compares two estimates of a field role. It cannot certify
the true focus. A zero in `resume_checks` means no such check ran.
For the public table, run the following offline integrity test from
this checkout. It regenerates the expected digest and checks pairing
and counter consistency. Raw packet provenance requires a private rerun.

```sh
python3 -B -m unittest discover -s tests -p test_goal1.py
```
