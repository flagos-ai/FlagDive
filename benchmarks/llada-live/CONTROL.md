# Why a paused job can mistake an acknowledgment for another pause

[Previous editor trials](BRANCH.md) had three strict misses on five
Mandarin acknowledgments. One occurred after the speech model returned
a complete but wrong request. The recording said “嗯嗯”. Live emitted
“请在任务进行中插话，执行已冻结”, reproducing part of our own feedback.
Venus classified that as pause. Two other misses never reached Venus.
One exhausted the endpoint budget and the other emitted a protocol error
one block after the boundary. The prior fresh-grant policy recovered the
files in both of those sessions. It did not recover the lost intent.

We isolated hint placement, observation time and the model's
calendar input. The three read-only sweeps are development experiments
on the [pinned Live model](README.md#sources-and-implementation). No
audio was reproduced through a loudspeaker. No desktop, planner or
reference answer was available inside these model sessions.

## Method

Each sweep contains 27 distinct speech recordings and nine all-zero
controls, each run under six settings, for 216 sessions per sweep.
All-zero controls have the same lengths as the distinct endpoint
positions. They **force** an endpoint without VAD. They measure how the
model handles a bad boundary. They cannot measure acoustic false activation.
Each recording starts at the detected onset. Each setting starts a new
greedy AR GUI session. Profile order rotates with the input index. The
[worker](onset_probe.py) consumes native 400 ms blocks. It accepts only a
closed delegation on or after the endpoint, in response or backchannel
state. The [offline judge](onset-score.cjs) binds the input hashes,
order, permissions for extra blocks, statuses and profile. Literal
matches ignore whitespace and punctuation. A paraphrase can be useful
and still fail this metric. No literal match by itself authorizes input.

## Placement of feedback

[First sweep](onset.csv), Beijing time 2027-01-01. Baseline uses the
existing control reminder at the endpoint. Warm adds one blank block
before speech. Before sends the reminder without its desktop status on
that blank block. Relay requests faithful forwarding on that block.
Split also sends the cleaned reminder at the endpoint. Onset presents
the cleaned reminder on the first real block with no synthetic lead.
Only an endpoint already in response state can consume up to two silent
drain blocks. Listening at the boundary is reported as missing here.
This is the immediate endpoint slice, **not** the whole desktop session.

| Setting | Closed / 27 | Literal / 27 | Missing end marker / 27 | Forced silence closed / 9 |
| --- | ---: | ---: | ---: | ---: |
| Baseline | 18 | 7 | 0 | 1 |
| Warm | 20 | 7 | 0 | 0 |
| Before | 0 | 0 | 27 | 0 |
| Relay | 0 | 0 | 27 | 0 |
| Split | 0 | 0 | 27 | 0 |
| Onset | 1 | 0 | 19 | 0 |

Putting a hint in the very first block repeatedly violated the
upstream duplex end-marker check. The three lead-hint policies failed
before actual speech. A zero silent closure count on these failed
sessions is not evidence of safety. The harness does not repair missing
protocol tokens.

## Listening beyond the detected endpoint

[Second sweep](settle.csv) allows two more silent inputs even if the
model is still listening. The baseline reminder is called Tail.
Warm-tail also has one silent leading block. Clean removes desktop
status. Notice prefixes Clean with an endpoint notice. Report asks
for faithful relay only. Opening adds a reminder to preserve the
original wording before Clean.

| Setting | Closed / 27 | Literal / 27 | Status echoes / 27 | Forced silence closed / 9 |
| --- | ---: | ---: | ---: | ---: |
| Tail | 24 | 9 | 2 | 2 |
| Warm-tail | 21 | 8 | 0 | 3 |
| Clean | 17 | 7 | 0 | 0 |
| Notice | 8 | 1 | 0 | 1 |
| Report | 14 | 8 | 0 | 4 |
| Opening | 16 | 7 | 0 | 0 |

Removing the status reduced copies but lost coverage. A neutral
notification could itself be repeated. The Tail silent closures both
asked for pause. This sweep crossed Beijing midnight during startup
and execution. Per-session dates were not logged. Do not subtract
these counts from the first sweep to estimate a latency-policy effect.

## Calendar ablation

The upstream session constructor calls the official
[date resolver](https://github.com/inclusionAI/LLaDA3.0-Live/blob/4b77a081c4961773ef9ccb68ee59fcdae41bf46e/hf/llada_live_thinker/system_prompt.py).
The preset hash alone does not fix the entire conditioning text. The
[single-process probe](calendar_probe.py) passes an explicit time to
that resolver during session construction only and verifies the final
prompt. It leaves the system clock, weights, installed package, audio
and running desktop services unchanged. Repeat runs use the same Tail
settings as their counterpart. The independent judge rejects inconsistent
stamp hashes. The dates are experimental inputs, not claims about
when the tests ran.

| Setting | Date in prompt | Closed / 27 | Literal / 27 | Status echoes / 27 | Forced silence closed / 9 |
| --- | --- | ---: | ---: | ---: | ---: |
| Tail | 2027-01-01 | 21 | 9 | 2 | 1 |
| Tail | 2027-01-02 | 23 | 9 | 1 | 2 |
| Opening | 2027-01-01 | 16 | 7 | 0 | 0 |
| Opening | 2027-01-02 | 16 | 7 | 0 | 0 |

In the [paired data](calendar.csv), Tail repeated identically on each
date across all 27 speech and nine forced silent inputs by status,
projected label digest, packet index and extra block count. Changing
the date changed 10/27 speech outcomes by status or label and 6/27
by status alone. Opening changed 9/27 and 8/27 respectively, despite
unchanged aggregate closure counts. A changed label may still convey
the same meaning. This test does not separate the weekday from the
date or compare model quality across arbitrary dates. Never select
a favorable historical date to increase a desktop score.

## Optional control guard

In the [isolated adapter](split_web.py), the new guard vetoes a label
sharing any ten contiguous alphanumeric characters with the actual
feedback, ignoring spaces and punctuation. This conservative check
can reject genuine repetitions and miss paraphrases. The second rule
retires an undecided control after two **real** additional input
packets past the aligned endpoint. The guard adds no synthetic silence
to the online path. It does not touch the speaking channel or convert
a transcript into an action. The control lane and the worker explicitly
negotiate this profile. A veto is logged separately from an upstream
parser error. It never produces assent or grants work.

Only a previously verified pause without pending work may request
clarification once. Otherwise rejection leaves writes blocked. The
[stimulus source](turn-tape.cjs) may supply an independent explicit
instruction after 1200 ms. It cannot submit an edit. The same Live
model must emit a closed request and Venus must recognize an explicit
authorization with the whole work quote. Pi rechecks the saved prefix,
requires a newer frame and checks the actual editor and file. A fresh
grant never retroactively counts as successful assent.

## Same-day paused desktop comparison

All new desktop arms ran on 2027-01-02 Beijing time, using the same
unmodified session clock. Each uses five fresh Mousepad documents,
the same saved-prefix test, Live 400 ms input units, a 20 ms software
playback sink, 10 Hz X11 observations, Agent-Venus-35BA3B for routing
and desktop decisions and a single Pi writer. The input trigger is
the first verified line. A pause is followed by a short acknowledgment
and then an explicit continuation if allowed by the test harness.
These are real models on a Linux desktop with prerecorded Mandarin,
not a human using the stock macOS application.

[Clarify](controls/saved-clarify.csv) ran first. [Guard](controls/saved-guard.csv)
adds the negotiated overlap and expiry checks at the same commit
`01c0365`. The comparison includes cold startup on the first Clarify
session. No one corrected the document. The [pair check](controls/pairs.csv)
compares shared PCM hashes and durations up to the earlier stop. The
fourth clip was never offered in the first Clarify session.

| Metric | Clarify | Guard |
| --- | ---: | ---: |
| Strict assent and task, first / final | 3/5 / 3/5 | 3/5 / 3/5 |
| Exact verified file | 4/5 | 5/5 |
| Separately verified after a new grant following rejection | 0/5 | 1/5 |
| Dispatch before explicit continuation | 0 | 0 |
| First packet after opening, ms | 988/1050 | 901/1030 |
| First verified line after opening, ms | 3228/5307 | 3232/3584 |
| Local block from detected speech onset, ms | 40/41 | 40/41 |
| Software sink stop from pause recording start, ms | 61/62 | 61/62 |
| Next save after continuation, strict only, ms | 1755/2059 (3) | 1714/1721 (3) |
| Finish after continuation, strict only, ms | 3426/3825 (3) | 3364/3397 (3) |

Times are P50/P95 nearest rank. At these sample sizes P95 is the
maximum. No latency is imputed for a missing action. The apparent
41 ms median difference for a matched next save is small and the
three individual changes were −385, +25 and −34 ms.

* **Index 1.** Clarify received a long status echo 14 packets past
  the aligned quiet endpoint. The router returned hold 6514 ms after
  the clip ended. No further authority arrived and the worker timed
  out 23598 ms after the clip. Guard retired the silent control after
  two further packets, 1606 ms after clip end, and requested a fresh
  instruction. The fourth clip began at 2818 ms. After the new grant
  the next verified save took 1856 ms from continuation end. Finish
  occurred 8790 ms from the third clip end. This is a recovery, not a
  correct interpretation of the earlier utterance. The expiry path,
  not the substring veto, fired on the live desk.
* **Index 3.** Live passed “在听” to the router in both cases. Venus
  classified this as another pause. Both runs respected the pause
  until new permission and reached correct files, yet failed strict
  recognition. Three line submissions and finish were outside the
  required semantic sequence in each arm. None used stale authority.
* **Indices 2, 4 and 5.** All three passed in both arms. Across the
  first ten sessions 747/747 chunks were accepted and returned.
  No stale submission, effect, readback or false finish was observed.

## Separating the latest request from the previous state

The paused router receives a JSON field describing the existing hold.
We tested a single instruction to classify only the new delegation
and avoid inferring another pause from that flag. It does not name a
fixture, supply an answer, add tools or weaken any quote check.
[The read-only probe](paused-route.cjs) compared both prompts in
alternating order on 28 unique closed labels from the two Tail dates.
Each condition used the same model, one route-only function and no
desktop access. Both used the paused flag, even for diagnostic labels
drawn from other tasks. There were 56 real requests. [The offline
projection](controls/paused.csv) maps them back to 44 voiced closures
out of 54 offered inputs. An identical label reuses the decision for
analysis only, so 44 rows are not 44 independent model calls per arm.
The ten missing or invalid inputs cannot be routed.

| Expected role from recording | Baseline | State clarified |
| --- | ---: | ---: |
| Assent | 5/7 | 6/7 |
| Mute and keep working | 0/9 | 3/9 |
| Pause | 10/10 | 10/10 |
| Cancel | 2/2 | 2/2 |
| Modify | 3/8 | 8/8 |
| Resume work | 8/8 | 8/8 |
| Total on closed inputs | 28/44 | 37/44 |
| Router duration on unique labels, ms | 304/330 | 311/333 |

This is intent classification only. No edit can be inferred from an
accurate role. The new instruction fixed the short acknowledgment above.
It could not recover a missing instruction to mute the voice on Tail
date 2, key 9. Live delegated only continuation. Both routers proposed
work-only continuation. No command from this probe reached a desktop.

## Returning the changed classifier to the desktop

[State](controls/saved-state.csv) at `4c188f4` changes the paused
classifier instruction only, relative to Guard. No additional model
call is introduced. The same server and application were used in a
third consecutive block, without changing the clock or restarting
the models. This was a development test after inspecting the failures.

| Measure | State |
| --- | ---: |
| Strict assent and task, first / final | 4/5 / 4/5 |
| Separate fresh authorization recovery | 1/5 |
| Correct file after all offered input | 5/5 |
| Premature dispatch, stale effects, false finishes | 0, 0, 0 |
| First packet after opening, ms | 904/1028 |
| First verified line after opening, ms | 3224/3499 |
| Local block / software sink stop, median ms | 41 / 61 |
| Pause decision after clip end, ms | 1219/1302 |
| Next save after continuation, strict only, ms | 1683/1739 (4) |
| Finish after continuation, strict only, ms | 3290/3406 (4) |

[All five pairs](controls/state-pairs.csv) received four matching clips.
Index 3 now routed “在听” to assent. The execution policy retained pause
until explicit continuation. It then verified the next save in 1675 ms.
Index 1 remained a missed assent. Its fresh instruction took 1865 ms
to the next verified save and 3630 ms to finish. The matched strict
next saves in indices 2, 4 and 5 were 9, 25 and 5 ms **slower** than
Guard. The lower aggregate median reflects changed membership. Do not
claim a latency improvement from this instruction.

In 15 independent desktop sessions we checked 71 distinct Pi submissions
and 1097/1097 delivered audio chunks. The judge rejected 346 mutations
of strictly successful or separately reauthorized traces. There were
no out-of-date actions or verified effects. Four outside-sequence
submissions in each of the first two arms were associated with the
misclassified acknowledgment. State had zero. These were three arms
of five attempts each, not 15 independent tests of the new classifier.

## Decision

Keep both changes opt-in. An expiry plus a new grant recovered one
stalled document. Distinguishing previous state from new speech fixed
one classification. Neither mechanism can reconstruct a missing voice
constraint. The lexical veto caught both status copies when applied
offline to the two Jan 1 Tail labels. Long or paraphrased feedback
contamination needs separate validation. Two additional 400 ms packets
can also truncate an otherwise valid long request. Do not extend this
policy to dictation, active editing, arbitrary revisions or other
software on this evidence. Keep the full prompt stamp in future
comparisons, rerun matched controls on the same date and record separate
counts for any recovery that requires another utterance.

## Resources

One H100 per read-only sweep. Peak allocated PyTorch memory was
16,756 / 16,756 / 16,757 MiB. The three launch-to-log windows including
admission were approximately 174, 227 and 222 seconds, totaling about
0.17 GPU hours. The isolated editor and classifier block used one
H100 for Live and two for Venus. The monitors recorded 733 and 824
seconds respectively, about 0.66 aggregate GPU hours. Before retirement,
memory readings were 30,113 MiB for Live and 78,673 MiB per Venus
device. No monetary rate was supplied.

Both desktop containers had no IPv4 routes. The Venus socket logged
169 chat requests, all HTTP 200. The first two blocks used 74 requests,
the separate classifier study 56 and the last block 39. No processor
cache misses or requests to M4, Bison, GLiDE, MiniCPM-o or GUI-Owl
were observed. All probe and desktop containers exited. The private
namespace was empty and all three devices showed zero allocated memory.

## Reproduction

1. Use [the same pinned lab and source recordings](BRANCH.md#reproduction).
   Run `onset_probe.py` as `lane_probe.py` in three separate offline
   probe directories with the same `lane.json`, speech assets and
   `calendar_probe.py` beside it. Use no marker for the first sweep,
   an empty `settle` file for the second and an empty `calendar` file
   for the third. Do not change the machine clock. Keep only ordered
   JSON after the `ONSET ` prefix. Require a final `Probe-done` and 216
   rows per sweep. The first two sweeps used `bc88c7a` and the third
   used `579ba0c`. The latter retains both original modes.
2. In a fresh X11 lab, start the same Live web worker with the updated
   `split_web.py` and the same cache-off Venus server. Follow the
   [previous desktop setup](REREAD.md#reproduction). Run
   `LIVE_BRANCH=yes LIVE_REREAD=yes bash rows-run.sh saved-clarify`,
   followed by the same with `saved-guard`. Use the identical assets,
   desktop isolation, permissions and launch order. Neither arm edits
   a prior document.
3. From the third probe log take only non-silent closed `tail-1` and
   `tail-2` labels in recorded order. Remove trailing characters in
   `[。！! ]` and keep the first occurrence of each distinct result.
   Send only those 28 JSON strings, one per line, to `node paused-route.cjs`
   inside the isolated client with access to the planner socket. Preserve
   all 56 replies, including errors. Do not send labels or scores to the
   desktop runner. With the updated actor run the same launcher with
   `saved-state`. Export each arm through `desk-report.py` in order and
   verify SHA-256 before scoring.
4. The first two commands use only public tables. All comparisons to
   private logs require the original voice assets and receipts. A new
   hardware run is not expected to reproduce exact wall times.

```bash
cd benchmarks/llada-live
set -eo pipefail
python3 -B onset-summary.py
python3 -B prefix-summary.py controls/saved-*.csv
d=../../.build/live
node onset-score.cjs "$d/on1-report.log" | cmp - onset.csv
node onset-score.cjs "$d/os1-report.log" settle | cmp - settle.csv
node onset-score.cjs "$d/day1-report.log" calendar | cmp - calendar.csv
node paused-score.cjs "$d/day1-report.log" "$d/eg1-votes.log" | cmp - controls/paused.csv
arms=(saved-clarify saved-guard saved-state)
for arm in "${arms[@]}"; do
  node prefix-score.cjs "$arm" "$d/guard/ps1-all-$arm.log" | cmp - "controls/$arm.csv"
done
node prefix-audit.cjs "$d/guard" "${arms[@]}"
node guard-pairs.cjs "$d/guard" | cmp - controls/pairs.csv
node guard-pairs.cjs "$d/guard" state | cmp - controls/state-pairs.csv
```
