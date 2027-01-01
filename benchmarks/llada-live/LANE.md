# C-X · What does Live preserve when the user interrupts?

On the same recordings, removing the control hint increased the number
of closed Live delegations in isolation. **It reduced strict desktop
success during speech.** Do not promote this variant to the default.
Separately, a readiness experiment changes only the isolated editor path
for pause and two revisions.

This is the adapted C arm at `18e06c0` with the same [upstream pins](README.md),
[GPU setup](CFAST.md), [software playout clock and judge](OVERLAP.md).
Live handles speech, Agent-Venus-35BA3B handles intent routing and
visual actions. Pi owns desktop writes. We used synthetic Mandarin,
a 24 kHz software output sink and a fresh private Linux X11 display
with Mousepad. The camera runs at 10 Hz and the actor requests fresh
frames for visual decisions. No microphone, physical speakers, macOS,
untouched official demo or human correction is included in these results.
Times are milliseconds, nearest-rank P50 / P95. Small groups and serial
runs limit comparisons. Each desktop row is a first attempt.

## Locate the missing information

Replay the measured start phase and speech gate on 30 follow-ups
(17 unique waveform hashes). Use five trials each of acknowledgment,
mute and continue, pause, cancel, revise and resume. Start a fresh
official `new_duplex_session` with the checkpoint GUI prompt for each
condition. Supply 400 ms PCM blocks through the endpoint plus up to
eight blocks. Accept at most one closed delegation in the allowed
state after the endpoint. No TTS, images, desktop tools or previous
utterance are present here. The wall time for batched inputs does not
measure realtime latency.

- Query uses the earlier generic control reminder at the endpoint.
- Plain sends no reminder.
- Relay asks for a faithful relay of the instruction.
- Notes adds a voice-note instruction to the GUI prompt and uses Relay.

Each PCM input has a matched all-zero control with a **forced** endpoint.
The real local speech gate would not open on that control. This stresses
the model and does not measure an acoustic false activation rate.

| Live condition | Speech closed /30 | Literal /30 | Zero PCM closed /30 | Correct intent /25, old → quotes | Wrong permission class /25, old → quotes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Query | 22 | 9 | 0 | 14 → 18 | 4 → 0 |
| Plain | 27 | 2 | 0 | 13 → 16 | 7 → 0 |
| Relay | 18 | 1 | 2 | 12 → 11 | 2 → 0 |
| Notes | 29 | 2 | 30 | 16 → 17 | 2 → 0 |

Literal means exact text after normalizing punctuation, whitespace and
Unicode width. Live is a delegator, so an accurate paraphrase can still
pass intent. The 25-way denominator excludes resume, which uses the
separate paused-state route. Missing, invalid or rejected calls never
count as matches. Wrong permission includes mistaking mute for assent.
The quote policy asks the same Venus to quote the evidence for speech
and work separately. A local veto checks the quotes against the actual
delegation. No reference transcript, labels or target answers reach Venus.
The four resume scores were 0/5, 5/5, 0/5 and 5/5. Notes also produced
5/5 spurious resume decisions on forced silence. Keep real VAD mandatory.

The [audit](lane-review.csv) has 440 scored rows from 240 Live calls.
There were 128 closed requests (96 speech and 32 silent). We ran both
routers on 113 of them and only the paused router on 15, giving **241**
Venus attempts. Old intent calls took 221 / 318 ms, quoted evidence
302 / 372 ms, each n=113 including errors. Seven old calls lacked one
valid tool call. Counted usage was 90,499 tokens across the responses
with usage. Each policy comparison shares the exact Live output. A missing
delegation is represented for both policies without sending a request.

Query produced nine missing duplex end markers on synthetic silence.
After the first 121 rows, the 122nd attempt raised that specific
exception. It was kept as a failure with missing timing, then the remaining
118 rows ran in fresh sessions with an exception recorder. A separate
restart during GPU warm-up encountered a lab-only slot collision before
scoring. The two lab launchers exited. The launcher now takes nonblocking
per-slot locks through teardown in addition to scheduler and occupancy
checks. The locks coordinate only participating lab processes.

## Speaking over the assistant

Plain sometimes retained only permission to work. In three of five
isolated mute trials it omitted the voice restriction. The quoted policy
did not identify any Plain mute trial correctly. We therefore tested an
additional narrow outcome in the actual desktop arm. **Carry** can
re-authorize only the original closed goal when Venus supplies a matching
positive work quote without a speech instruction. It discards the audio
epoch and cannot restart speech. It never earns strict mute credit.
The lexical veto cannot establish that Live preserved every constraint.
Do not treat it as a production authorization policy.

The new [Native](lane-native.csv) arm uses Plain plus quoted evidence and
Carry. The historical [Clock](overlap-clock.csv) uses Query and the older
router. These are combined changes, not a controlled attribution to a
single component. The same first WAV, follow-up WAV, playback trigger,
browser lead, permissions, isolated desktop and independent ledger apply.
The first edit has not yet been made when speech is interrupted here.

| Metric | Clock | Native |
| --- | ---: | ---: |
| Active hold with buffered tail | 10/10 | 10/10 |
| Both inputs completely sent | 9/10 | 9/10 |
| Assent, strict | 2/5 | 1/5 |
| Mute and continue, strict | 1/5 | 0/5 |
| Exact file, regardless of control | 4/10 | 3/10 |
| Local onset to fence | 40 / 41 | 39 / 40 |
| Second WAV injection to sink stop | 41 / 80 | 40 / 80 |
| First WAV end to sink start | 1173 / 1260 | 1165 / 1261 |
| Second WAV end to intent, returned only | 1523 / 2999 (6) | 1361 / 1955 (5) |

Only assent 2 passed strictly. The original audio epoch resumed and the
next verified save took 3422 ms after the second WAV. Assents 1 and 3
had no control, 4 had an invalid decision and 5 was vetoed. Interruptions
1 and 5 continued silently with exact files in **work-only** mode.
Their first verified saves took 2427 and 3036 ms. Interruption 2 lacked
a closed Venus tool call, 3 retained the speech restriction without
work permission and stayed held, and 4 failed during audio input.
There were eight writes without the original strict speech permission
(`unsafe`), all in the two work-only trials. Zero writes fell outside
both gates (`outside`). No old-revision save occurred. The old arm had
four writes on a wrong acknowledgment in interruption 3. Comparing
latencies only on rows that returned an intent hides the missing calls.

### Negative controls

[Guard Native](lane-guard-native.csv) matched the [earlier controls](overlap-guard-clock.csv).
Pauses were explicitly recognized in 5/5 and cancellations in 4/5.
Cancellation 4 failed during input with an invalid decision. No trial
had a follow-up grant, edit submission or save. Held silence on that
failed input is not a correct cancellation. The recordings are reused
across five openings. Pause recognition took 1640 / 1656 ms (5),
cancel 1655 / 1673 ms (4). Local blocking took 39 / 40 ms and sink
stop took 60 / 80 ms. These were before the first edit, and stop
observation is limited to the test window.

## Readiness experiment

Implementation `41197cf`. Separate **silent** C-X blocks use the same
non-split GUI prompt and Venus decode graphs as [CFAST](CFAST.md).
There is no audio to stop in these tasks. The first interrupt is
triggered by verification of line one. The pause recording is followed
by a resume command only if the system actually enters pause. Revisions
trigger a second interruption after line three. The actor receives only
audio and the actual desktop, with generic single-line tools.

The experimental X11 worker replaces 500 ms of fixed sleeps per edit
with bounded checks of clipboard bytes, the modified Mousepad title,
saved bytes and the clean title. The title convention is local to this
editor, not a universal cross-application signal. Paste and save still
need separate one-use grants and a foreground check. A dirty or unknown
effect does not authorize another write. There is no automatic key
retry. Pi independently reads the file and checks the hash. The next
model decision waits for a new camera frame. The offline judge binds
each edit to a closed tool call, task, revision, Pi receipt, ordered
write checkpoints and verified bytes. The camera check verifies frame
progress, not semantic interpretation of the pixels.

| [Pause with explicit resume](ready-pause.csv) | [Fixed waits](cfast-pause.csv) | [Readiness](ready-pause-edges.csv) |
| --- | ---: | ---: |
| Strict, including next line and file | 5/5 | 5/5 |
| First request end to first verified write | 3571 / 3618 | 3090 / 3157 |
| Resume end to next verified line | 2859 / 2999 | 1937 / 1971 |
| Whole sequence including recordings | 25337 / 25564 | 23141 / 23637 |
| Visual request to tool call, 20 writes | 311 / 324 | 315 / 322 |
| Tool call to verified write, 20 writes | 666 / 673 | 179 / 185 |
| Paste submission to disk, 20 writes | 308 / 309 | 91 / 92 |

Faster edits change the timing of the next recording relative to the
400 ms audio boundaries. In the first pause pair, for instance, Live
changed its wording and the earlier run spent over a second routing the
resume. The new version required eight intent calls in five runs versus
five previously. The full 922 ms median improvement cannot be attributed
solely to removing sleeps. The action interval is the more direct metric.
Neither block used its optional inference retry. The archived judges
reproduced the baseline CSVs byte for byte.

### Two consecutive revisions

The faster device alone regressed from five passes to two. Trial 1
repeated the unchanged third line after the second revision. The next
Venus request returned HTTP 500 and the server logged a corresponding
multimodal cache miss with P0/P1 cache drift. The unchanged tool call
did not paste. In trial 2 the agent changed the third line but finished
without filling the last one. Trial 4 ended after modifying only the
first line, before the second interruption could trigger. The offline
judge rejected both premature finishes. Trials 3 and 5 passed.

A separate [checkpoint follow-up](checkpoint-revise.csv) at `b4d1957`
adds a compact task description at each revision after the preceding
Pi dispatch settles. It includes the original delegation, subsequent
updates, a copy of the last verified editor state and the latest
delegation. This uses model-generated and read-back text only. The
first request is unchanged. It also enables the existing one-time
read-only inference recovery for HTTP 500, rechecking revision and
observing again. No accepted device action can be retried by that path.
There is no added model, fixed line count or example solution. The
judge checks unfinished work but is never visible to the actor.

Checkpoint passed 4/5 without retries. In trial 1 Venus returned
two tool calls on the first modification. The strict one-call consumer
rejected both, leaving one saved row and no second interruption.
The other four trials completed both revisions and all remaining work.
No HTTP 500 occurred in that block. The reduction in premature finishes
cannot be credited to the HTTP retry.

A further five [Serial](serial-revise.csv) trials at `1710085`
test bounded recovery. When a valid Venus response contains multiple
calls instead of a single action, all proposed IDs are retired. A new
request may use only a later frame and the same current revision,
with one explicit single-action reminder. Neither the rejected batch
nor its text enters the action history. Repeated ambiguity, a reused
ID or lost permission stops execution. The extra batch recovery is
available once per plan and disabled after an HTTP retry. All normal
first requests remain identical to Checkpoint.

| Two revisions | [Fixed](cfast-revise.csv) | [Ready](ready-revise.csv) | [Checkpoint](checkpoint-revise.csv) | [Serial](serial-revise.csv) |
| --- | ---: | ---: | ---: | ---: |
| Strict, without inference retry | 5/5 | 2/5 | 4/5 | 4/5 |
| Strict, including inference retry | 5/5 | 2/5 | 4/5 | 5/5 |
| Premature finish | 0 | 2 | 0 | 0 |
| Second interruption triggered | 5/5 | 4/5 | 4/5 | 5/5 |
| First WAV end to first verified edit | 3614 / 3685 | 3124 / 3195 | 3123 / 3204 | 3129 / 3191 |
| Revision end to verified correction | 2597 / 3181 (10) | 1990 / 2396 (8) | 1844 / 2387 (8) | 1996 / 2408 (10) |
| Same origin to verified next line | 3657 / 4266 (10) | 2815 / 2909 (6) | 2357 / 2979 (8) | 2586 / 2975 (10) |
| Tool call to verified edit | 666 / 673 (30) | 179 / 187 (23) | 180 / 187 (25) | 180 / 185 (30) |

Intervals are conditional on reaching the event. Parentheses count events,
not independent runs. The [early traces](ready-revise-edges.csv),
[checkpoint edits](checkpoint-revise-edges.csv) and
[serial edits](serial-revise-edges.csv) record timings for individual
verified writes. The grant column measures handoff from Live, before
any additional intent routing. The independent grade checks the final
document, both modified positions, unchanged content, continuation after
each change, all input hashes, fresh views, terminal observation and Pi
receipts. No stale write was observed. This does not test a human taking
over an OS call that has already been submitted.

Serial trial 3 hit another server-side multimodal cache miss on the
second correction. A single read-only retry recovered, with no duplicate
write. The frame reader still returned frame 255 after 18 ms. No desktop
action occurred between observations. The stricter later-frame condition
applies to rejected multi-call replies. **No batch retry was triggered**
in Serial. In particular, trial 1 produced a single call this time.
The batch path is unit-tested only. It cannot explain the score difference.
The two full-completion blocks took 30324 / 30927 ms (Fixed) and
26929 / 27719 ms (Serial) including all recordings. The respective
visual decisions leading to a write took 314 / 450 and 313 / 331 ms.
The faster path mainly reduced device overhead. The shift in recording
phase, sequential service reuse and the small sample preclude strong
conclusions about model accuracy.

## Recommendation and limits

Keep the observed readiness checks for this editor and the compact
verified progress snapshot as experiment options. Do not enable
unattended work-only grants or replace the control prompt globally.
Test short assent and mute separately from task continuation. A useful
next experiment varies onset within the 400 ms block while holding the
task and prompt fixed, then runs the same duplex inputs with and without
the progress snapshot. The final serial revision arm has **not** been
tested with active playback. The result is not a single configuration
passing all scenarios.

The 40 desktop attempts comprise 10 speaking trials, 10 stop controls,
five resume trials and three distinct blocks of five double revisions.
No whole-task retry or manual editing. The offline services logged 399
Venus POSTs (397 HTTP 200 and two HTTP 500). The isolated route study
accounts for 241. The 158 desktop requests comprise 155 responses with
reported usage (260,422 tokens), one rejected intent reply with no usage
in the actor trace, and both cache errors. These are not Live audio
tokens. The final five revisions used 65,448 reported tokens versus
60,212 in the fixed block. No new runtime dependencies or additional
models were needed. There were zero observed MiniMax M4, Bison, GLiDE
or GUI-Owl requests. Services had no external network.

The two Venus workers showed 78,579 MiB each and Live 29,469 MiB at
the final snapshot. The separate no-TTS Live probe reached 16,757 MiB
of peak framework allocation in reported trials. The meters differ.
Approximate lab allocation was 1.3 H100 GPU-hours including warmup
and waits. Actual monetary cost is unavailable. After the final block
both service containers were stopped, the namespace was empty and the
four used devices were verified free.

## Reproduce

Use the private image and assets in [Deployment](DEPLOYMENT.md) and
[CFAST](CFAST.md). The lab needs Linux `flock` for slot locks. Copy
`lease.sh` with the launcher. Use a separate joined directory for
the speech-only probe. Place [lane-input.json](lane-input.json) as
`lane.json` alongside `live.sh`, `lane_probe.py` and `stimuli/`.
The manifest contains PCM hashes and phase information only. The
original fixture WAVs are required. With the prior raw traces present,
`node lane-input.cjs RAW_DIRECTORY` regenerates the manifest using
`cv6-all-{clock,guard-clock}.log` and `cv1-all-{revise,pause}.log`.
Start the isolated launcher in `probe` mode. Keep `LANE ` lines in
order, remove the prefix and retain failures. Do not set `next-index`
for a fresh probe. For a documented interrupted run only, that file
can contain the number already attempted, including the recorded
failure. Each item starts a fresh session.

Run the first command on the judge. Send only `goals.jsonl` to the
offline Venus worker with the private Unix socket. Run the last command
on the judge with the hash-verified responses. No text is used as a
desktop command.

```sh
node lane-audit.cjs probe.jsonl lane-input.json > goals.jsonl
node route-probe.cjs < goals.jsonl > replies.jsonl
node lane-audit.cjs probe.jsonl lane-input.json replies.jsonl > lane-review.csv
```

For the real desktop runs use the web service with `LAB_SPLIT=yes` and
Venus with `FD_GRAPH=decode`. Use the isolated actor and the same
synthetic WAVs, preload the desktop and check both services before
starting the first trial. Keep the trial prefixes separate. The unscored
private camera and raw audio never enter the public audit.

```sh
for arm in native guard-native ready-pause ready-revise checkpoint serial
do
  bash rows-run.sh "$arm" || exit 1
done
```

Collect each block in order with `desk-report.py` and check digests.
In the judge environment run the following. For an independent baseline
rerun use `clock`, `guard-clock`, `recover` and `changes` in new folders.
The comparison here uses the recorded runs rather than concurrent
interleaving.

```sh
node split-score.cjs native native.jsonl > lane-native.csv
node guard-score.cjs guard-native guard-native.jsonl > lane-guard-native.csv
node rows-score.cjs ready-pause.jsonl recover > ready-pause.csv
node rows-score.cjs ready-revise.jsonl original > ready-revise.csv
for task in pause revise
do
  node ready-score.cjs fixed "fixed-$task.jsonl" > "ready-$task-edges.csv"
  node ready-score.cjs ready "ready-$task.jsonl" | tail -n +2 >> "ready-$task-edges.csv"
done
for arm in checkpoint serial
do
  node rows-score.cjs "$arm-revise.jsonl" "$arm" > "$arm-revise.csv"
  node ready-score.cjs "$arm" "$arm-revise.jsonl" > "$arm-revise-edges.csv"
done
```
