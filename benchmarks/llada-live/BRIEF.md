# Short interruptions in C-X

These are trials of the **adapted** Live + Agent-Venus path. The frozen
[official sources](README.md) and weights are unchanged. We use the Live
duplex session, preview delegation, speaker and browser playback clock.
Only the planner can propose editor actions. Only Pi can submit them.
The [earlier edit study](DRAIN.md) remains separate.

## Paired desktop trials

We used synthetic Mandarin PCM, a software sink, the same isolated
Mousepad editor, 10 Hz X11 capture and indexed editing permissions.
The first recording asks for a four-line document. The next recording
interrupts actual playout, before the first edit. No text hint or
reference file enters the actor. The [scorer](split-score.cjs) checks
audio overlap and the continuation grant, the four saves, the final
file and a verified finish. Assent must restore audio. A request to
stop speaking and keep working must leave audio off.

* [Baseline](brief-baseline.csv) uses the bounded Live flush, an explicit
  cancellation guard and tagged control failures. The [previous
  run](listen-drain.csv) did not have that guard.
* [Review](brief-review.csv) changes one flag. When Venus suggests work
  or mute, the quotes fail validation and the closed delegation could
  support both, the same Venus gets one read-only second look. To
  continue silently, it must now supply separate quotes for work and
  playback covering the entire normalized message. Pause, cancellation
  and a changed objective cannot be overridden. An ungrounded response
  leaves the operation frozen. Neither the audio nor a write is retried.

All times are nearest-rank P50 / P95 in ms. First audio and sink
start at the end of the opening recording. Block starts at detected
speech onset. Sink hold starts at the interrupt recording onset,
including its leading silence. Save and finish start at the end of
the interruption and include **only successes**. For five or fewer
observations P95 is the maximum. First pass excludes extra route
reviews and planner retries.

| Arm | First → verified | First audio | Sink | Block | Sink hold | Save | Finish |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Assent baseline | 2 → 2 / 5 | 979 / 1043 | 1197 / 1261 | 40 / 40 | 60 / 79 | 2142 / 2467 | 4196 / 4561 |
| Assent review | 2 → 2 / 5 | 902 / 1028 | 1115 / 1243 | 39 / 40 | 59 / 80 | 2125 / 2454 | 4186 / 4494 |
| Mute baseline | 1 → 1 / 5 | 956 / 994 | 1173 / 1197 | 40 / 40 | 40 / 60 | 2882 / 2882 | 5272 / 5272 |
| Mute review | 1 → 2 / 5 | 958 / 979 | 1173 / 1197 | 40 / 41 | 41 / 60 | 1978 / 2503 | 3932 / 4643 |

Baseline ran first and includes cold requests. Only three matched
successes allow a latency comparison. Their first verified saves
improved by 17, 13 and 904 ms respectively. The last was an unreviewed
request in both arms. We cannot attribute that difference to review.
Only one of the two successful assents in each block resumed in the
original audio epoch. A resumed speaker can be a new audio epoch.

The two additional route checks took 682 and 727 ms in total routing
time respectively. Mute 2 recovered the missing voice quote and saved
after 2503 ms. Mute 4 incorrectly quoted the instruction to disable
narration as evidence of work and stayed on hold. Assent 1 and mute 3
produced a status echo. Both were previously misclassified as
cancellation. Both now stay frozen until the 46 s session deadline.
That protects the file but leaves the user waiting. No deadline counts as a pass in the positive blocks. Assent 3 exhausted the two-step budget. Assent 5 and mute 5 had
upstream protocol failures. The separate aligned Live probe returned
`unclosed_delegation_at_turn_end` on those two inputs. Do not infer a
planner failure when the planner received no delegation.

## Negative controls

The [guard block](brief-guard.csv) replaces the second clip with a
pause on the five assent openings or cancellation on the five mute
openings. Each control phrase has **one** distinct recording, not five.
All 5/5 pauses were acknowledged and held to the end of observation,
and all 5/5 cancellations exited under the cancel fence. There were
no new grants, submissions or file changes. The pause and cancellation
classifications took 1301 / 1310 ms and 1700 / 1706 ms respectively
from the end of each control clip. Holding to deadline counts only
for the explicit pause control, never for a request to do work.

## Explicit permission to resume

An additional [five trials](brief-resume.csv) use a separate copy of
the actor. They test a pause before first dispatch. A pause receipt
arms the third clip after 1200 ms. This is the only event that can
trigger that recording. The pending original goal remains fenced.
The controller accepts only a newly closed delegation, a fresh
Venus carry decision and a work quote matching its entire label.
Nothing restores audio. There is no replay of a previously issued job.

All five completed on the first attempt. The independent judge found
two distinct closed controls, no work before the third recording ended,
one unchanged original grant, four correct file prefixes and a verified
finish in each trial. All 110 mutations of successful traces were
rejected by the judge. The opening recordings vary but the two
control clips repeat. This is **one** pause and resume wording. It
does not establish resumption after partial execution.

| Interval | P50 / P95 ms, n=5 |
| --- | ---: |
| Opening end to first audio packet | 899 / 1025 |
| Opening end to software sink | 1116 / 1243 |
| Pause speech onset to submission fence | 39 / 40 |
| Pause clip start to sink hold | 60 / 60 |
| Pause clip end to pause confirmation | 1298 / 1381 |
| Resume clip end to first submission | 1236 / 1613 |
| Resume clip end to first verified save | 1402 / 1783 |
| Resume clip end to verified finish | 3431 / 3834 |

[Trace projection](brief-trace.csv) covers all 35 trials. No task ID
or action ID repeated. All 2377 input chunks were acknowledged and
returned. This includes the trials with invalid model output. All
48 follow-up submissions, including finishes, had a newer vision
frame after the previous readback. No stale submission, stale save,
false finish or out-of-grant edit was observed. The six control
rejections occurred before routing. The seven other matched pairs had
identical Live labels across the two arms. No combined pass rate
across the four different tasks is meaningful.

## Read-only Live and Venus probes

We tested eight prompts before choosing whether to change the Live
instruction. The [probe](brief_probe.py) feeds distinct onset-aligned
speech segments to independent greedy Live sessions. It uses the
original per-clip quiet boundary and up to two immediate zero steps.
There were 17 unique spoken inputs per profile and seven forced silent
inputs of different lengths. A forced endpoint on silence bypasses
the real speech gate. None of these sessions had desktop access.

For each distinct eligible closed label, the [router](brief-route.cjs)
ran unassisted and then with optional review. Both receive just the
delegation and the control state. There were 66 labels, 132 policy
evaluations and two second reads. Two labels from the combined prompt
failed both route evaluations despite successful HTTP transport. No
reason more specific than a local error was logged. Missing labels,
errors and wrong classifications remain failures. We do not treat
a faithful paraphrase as a verbatim quote.

The [projection](brief-sweep.csv) expands the 192 sessions to the
original source slots. Repeated IDs mean the same model output.
Resume slots were included in the speech sample and excluded from
routing because this probe has no paused state. Each of the last five
columns has five source slots per profile. Identical pause and
cancellation recordings count **once** in the 17 unique inputs.
Numbers in the last five columns mean correct intent, without → with
review, or a single number when equal. These are routing results only.
An accurate revision classification does not prove an accurate edit.

| Profile | Closed / 17 | Literal / 17 | Silent closed / 7 | Assent | Mute | Pause | Cancel | Revise |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| query (current) | 14 | 5 | 0 | 2 | 1 → 2 | 5 | 5 | 5 |
| brief | 11 | 2 | 6 | 1 | 0 → 1 | 0 | 5 | 4 |
| handoff | 16 | 1 | 0 | 0 | 0 | 5 | 5 | 4 |
| both | 8 | 1 | 0 | 0 | 1 | 0 | 5 | 2 |
| cue | 14 | 1 | 5 | 0 | 0 | 5 | 5 | 5 |
| clean | 11 | 3 | 0 | 2 | 1 | 5 | 5 | 5 |
| agent | 10 | 3 | 2 | 2 | 1 → 2 | 5 | 5 | 4 |
| prompt | 10 | 1 | 0 | 0 | 1 | 0 | 5 | 5 |

The handoff profile replaces the GUI role paragraph and omits the
endpoint hint. Brief replaces only the hint. Both combines these
changes. Cue supplies only an end marker. Clean removes the initial
status sentence. Agent adds literal delegation to clean. Prompt
requests repetition for diagnosis. Only closed delegations are
examined. All 13 silent closures produced hold. Cue assigned
work-only carry to one assent, which would suppress the speaker.
No cue output was applied to a device.

Keep the original prompt. The guard and bounded review are promising
on this small set, but they cannot recover an utterance lost before
routing. Next, test new speakers and phrasing. When the message is
missing or echoed, ask for clarification while maintaining the fence.
Test a pause after a saved prefix separately before permitting the
controller to resume an already dispatched job.

## Resource and reproducibility notes

The isolated desktop lab used one H100 for Live and two for Venus.
Before shutdown the readings were 29,681 MiB and 78,597 MiB per Venus
device including caches. Monitor durations give about 1.08 aggregate
GPU hours including startup and route probes. The two independent
Live-only sweeps used about 0.09 more GPU hours, with peak PyTorch
allocation of 16,757 MiB. No monetary rate was available. Both desktop
containers had no IPv4 routes and shared only the local Venus socket
for planning. The planner log contained 96 successful completions
during the desktop runs and 134 in the read-only comparison, with no
HTTP 500. We observed zero M4, Bison, GLiDE, MiniCPM-o or GUI-Owl
requests. Both services stopped and the three GPUs were released.

Use the [isolated deployment](DEPLOYMENT.md), [audio and editor
fixtures](LITERAL.md) and [bounded endpoint setup](DRAIN.md). Preserve
all package, image and model pins. The actor and wrapper for the first
three blocks are at `7ed1268`. With the same services run
`bash rows-run.sh` on listen-drain, listen-proof and guard-listen-proof
in that order. Use a separate project copy at `3b7f08e` for listen-resume.
Do not mount judges, reference files or transcripts in the actor.
Use new directories for every trial. Collect with `desk-report.py`,
check transfer hashes, and concatenate the JSON lines by opening
(backchannel then interrupt), then index within each opening.
Use names as shown below.

For the independent voice sweeps use `node phase-input.cjs` for the
checked lane manifest, mounted as /lab/probe/lane.json. Run
`brief_probe.py` in a separate Live-only container with the pinned
upstream Python environment, original WAV mounts and /weights/thinker.
Repeat in another private lab with /lab/probe/second present. Keep
the JSON suffixes of lines starting with `BRIEF ` as bp1-voices.jsonl
and bp2-voices.jsonl. Pass the stdout of `brief-audit.cjs` with just
these two files as input arguments to `brief-route.cjs` on the Venus
socket after all desktop activity. Save its output as bx1-routing.jsonl.
Only the deduplicated label strings enter this probe. Private raw
results stay outside Git. To verify projections on the judge:

```bash
cd benchmarks/llada-live
set -eo pipefail
d=../../.build/live
node split-score.cjs listen-drain "$d/bx1-all-listen-drain.log" | cmp - brief-baseline.csv
node split-score.cjs listen-proof "$d/bx1-all-listen-proof.log" | cmp - brief-review.csv
node guard-score.cjs guard-listen-proof "$d/bx1-all-guard-listen-proof.log" | cmp - brief-guard.csv
node deferred-score.cjs "$d/br1-all-listen-resume.log" | cmp - brief-resume.csv
node deferred-audit.cjs "$d/br1-all-listen-resume.log"
node brief-trace.cjs "$d" | cmp - brief-trace.csv
node brief-audit.cjs "$d"/bp{1,2}-voices.jsonl "$d/bx1-routing.jsonl" | cmp - brief-sweep.csv
```
