# Live result order and no-effect recovery

A slow visual review holds up a posted action. Meanwhile another proposal
can be rejected immediately. The live client used to send the refusal first.
The model then received an older action result after the newer refusal. Both
results could be correct individually.

## What changed

`5026fc7` reuses the existing ordered screenshot reply map for live computer
input. Each final tool call reserves a place. An available prefix flushes
immediately, even across unit boundaries. Only the screenshot transport
waits for its unit to close. Media and the Pi writer remain asynchronous.
The limit is 32 unresolved or buffered replies. Overflow fails closed.

A held result is queued locally. It cannot count as sent or consumed. At
cutoff the operator still distinguishes an action with an unknown post
outcome, a confirmed post with unknown effect, and a cancelled proposal.
A pending result blocks a later completion claim. An upstream service
without explicit receipts cannot synthesize consumption.

## What the counters measure

Use the [standard launcher](arena-run.md) and a private trial directory.
Analyze the logs from this checkout, including for older actor versions.

```sh
python3 benchmarks/arena_trace.py --run probe COMMIT DIRECTORY
node tests/reply-order.cjs DIRECTORY/events.jsonl
```

The [per-attempt subset](receipt-order.csv) uses the proposal event order
within one session. A descent occurs when the next ranked result has a
lower original call index than the previous ranked result. A run of
indices 3, 1, 2 has one descent. Equal millisecond timestamps retain log
order. The result and applied counters use separate streams. Missing and
unranked results do not prove a clean acknowledgment path. A no-effect
refusal is a negative receipt with status `repeated_without_change`.
A review is an advisory on that same receipt, never a new action.

Reply P50 and P95 measure time from the client's completed tool-call
event to its outgoing result. This includes Pi, any visual checks and
waiting for prior results. Pooled rows use all matched calls, with the
median and nearest-rank P95. These are neither user-perceived response
times nor estimates from independent model samples.

## Offline timing replay

In the [fifth uniform cohort](https://github.com/flagos-ai/FlagDive/pull/35)
all 13 traces contained a result-order reversal. There were 751 adjacent
descents in 4,887 outgoing results and 750 in 4,882 consumptions. Five
missing acknowledgments remain missing. These are historical traces
with optional click localization, separate from the new solo runs.

`tests/reply-order.cjs` sends only anonymous call positions with synthetic
results through the live ledger on a fake socket. It uses the recorded
arrival times and checks every output against its proposal rank. It
ignores the tool payloads, never executes actions and cannot predict
how a model would respond. Across the 13 traces every output appeared
exactly once in proposal order. Peak backlog was five. Holding 1,657
results behind earlier work added a positive delay, with P50 0 ms,
P95 187 ms and maximum 1,347 ms across all 4,887 results.

## Live experiments

The original browser source, guest operator, Chromium, WebRTC receiver,
tool declarations and upstream instructions were fixed within each pair.
All new probes used the patched MiniCPM-o 5.5 service, Pi, one-second units
and 10 Hz video. Only the official task text, browser pixels and sound
were available. No AX, OCR, DOM, extra decision service, M4, or coordinate
assistant was used. Run `node benchmarks/run.cjs CODE DIRECTORY patched 30 solo`
in the CSV order using a fresh directory per attempt. A receipt grace
unit can extend a 30-second probe by ten video slots after input cutoff.
These short runs are ineligible for a ladder score.

### Development probes

One fresh attempt each on three previously seen environments per variant.
Order alternated between E2/E4/B1 and B1/E4/E2. All four variants had
one post followed by a changed screen across the three attempts.

| Variant | Version | Ranked results | Result / applied descents | No-effect refusals | Posts | Reply P50 / P95 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Original | 3226871 | 216 | 10 / 10 | 125 | 17 | 1 / 391 |
| Ordered | 5026fc7 | 151 | 0 / 0 | 82 | 19 | 1 / 668 |
| Earlier review | e8c805e | 155 | 0 / 0 | 78 | 20 | 1 / 449 |
| Explicit review | 9e269d2 | 205 | 0 / 0 | 143 | 18 | 1 / 397 |

Ordering removed observed reversals at the cost of a higher pooled
P95 in this sample. A change in refusal count alone cannot establish
recovery. The ordered B1 run ended early on a finish claim with no
verified report. The earlier review used the first consumed matching
no-effect refusal as evidence for a subsequent advisory. The explicit
review also spelled out the lack of visible change and suggested
reconsidering the approach. Neither established better task progress.
Both feedback changes were reverted in `b9d1787`. The actor at that
point was byte-identical to `5026fc7`.

### Five additional A1 pairs

A1 was outside the three development probes. It had been seen in
earlier cohorts. Alternate which version goes first in each pair,
starting with the ordered build. All ten used new browser contexts and
repeated the same assignment. They are not ten independent tasks.

| Version | Probes | Accepted slots | Held | Results / applied | Posts | Clicks | Moves | Reply P50 / P95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 5 | 1,550 | 20 | 252 / 252 | 79 | 5 | 70 | 124.5 / 201 |
| Ordered | 5 | 1,550 | 24 | 252 / 252 | 77 | 5 | 64 | 66.5 / 221 |

Neither version exhibited a descent on A1. Both had five runs with
multiple posts in one session. The audit linked 74 original and 72
ordered adjacent pairs to a later proposal after the first acknowledgment
with the prior pixel change in view. Most inputs were pointer movement.
The application can animate without user input, so a changed frame is
insufficient to establish a correct click or progress. These results do
not establish a speedup. All ten reached the cap with no detailed report.

### Direct shutdown

Normal operator cutoff first resolves active inputs through its own
delivery ledger. Directly ending a live session can bypass that step.
Before `accc9de`, a slow outstanding call could receive a generic failure
or a negative post even when the client could not rule out delivery.
Two regression tests reproduced the fallback on the standard and patched
message formats. The client now marks a handoff before it calls the
executor. On direct shutdown an unresolved handoff receives
`posting_unknown`. A deferred finish that was never handed off receives
`cancelled`. A late reply cannot replace either outcome. No extra
executor or retry is involved. The tests use local transports and do
not imply that both deployments were used for live trials.

One additional patched E2 probe on `accc9de` exercised ordinary operator
cutoff. All 68 results were consumed in order. Five inputs were posted,
none followed by an observed pixel change. There were still 51 no-effect
refusals. This is a separate smoke test of the final client.

Across the 23 short probes all media streams drained. The audit found no
new input request after cutoff and no unresolved post. None produced
a detailed export and each runner exited nonzero. The ordering fault
is reproducible in the client. Its removal alone did not solve the model's
repetitive behavior. These probes do not establish AX, microphone,
standard-service, or long-running task performance.
