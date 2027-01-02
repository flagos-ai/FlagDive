# MiniCPM-o speech control on X11

## Question

After a second spoken instruction, does a verified progress receipt
and a delayed rejection help the same real-time model continue? Can a
direct correction proposal be distinguished from an actual authorized
edit? The experiment uses fresh X11 desktops and [the same Mandarin
stimuli](fixtures.cjs) as the [Live study](TURNS.md). It is independent
of the earlier cross-application [A-X/B-X transfer block](DESKTOP.md).

## Conditions

- **Turn-A** is the common Linux adaptation with the MiniCPM-o client,
  speech gate, scheduler and Pi runtime from `df8f317`. The receipt for
  a denied action is sent immediately. This is a new adapter for the
  original stack, not an unmodified macOS application.
- **Turn-B** adds short, content-free progress fields to the return
  status (revision, verified line count, last changed line, next allowed
  class). During an interruption it defers the first listening rejection
  until local end-of-speech or another fence. It holds the call ID and
  tool name, never a queued edit. Other rejections are immediate. This
  measures the combined receipt change without isolating the two factors.
- **Turn-I** is an optional follow-up with a changed tool schema. A type
  proposal for an existing line may explicitly supply `revise_at` equal
  to the current revision. A fresh edit still needs a current speech
  boundary, valid parameters in Pi, an unchanged document and foreground,
  a real content change, and a successful readback. A plain type after
  interruption still cannot authorize itself. A model-supplied revision
  is a correlation check, not proof of user intent. Keep this option in
  a disposable lab only. Never pool its scores with Turn-B.

The A/B actor files for the first block are frozen at `ad45e2a`. The
two arms share the exact same prompts, tools, scheduler, service, 10 Hz
live pictures, 1,000 ms units, 20 ms PCM stream and 45 s decision budget.
The source and the judge know the trial key. It is not a model input.
Only a completed call on the non-spoken channel can operate a device.
There is no semantic ASR, GUI-Owl, AX, reference answer, or script that
fills any line. Each requested line is saved in Mousepad through the
model-independent [editor device](row-device.cjs), which reconstructs the
document from previously verified lines and the proposed edit. This is
a constrained editor task, not free-form keyboard or pointer control.

## Interruption contract

The source releases the first follow-up after a verified one-line save.
For revision it releases a second correction after the third verified
row. For pause it waits 1.2 seconds from an accepted pause to inject
resume. For overlap it waits for a playing block at least 250 ms after
first playout. A missed trigger remains in the first-attempt denominator.

The second speech onset aborts the old revision and clears a timed
software PCM queue. A new authorization requires a real `observe` intent
tool call on a fresh revision after the local quiet boundary and a
completed model unit covering that boundary. During a pause only an
explicit resume can reopen writes. A correction must name its row.
Only the next unwritten line can be appended. A strict result includes
the matching PCM digests, receipts consumed by the server, a coherent
Pi/device ledger, independently checked file bytes and the correct
intent and terminal action. Turn-I additionally permits a single
validated inline correction. For a cancellation an exact one-line file
with no explicit cancellation counts as a protective hold only. A
deadline, spoken promise, rejected proposal or premature finish does
not satisfy the task. We measure the time to a matching refused edit
separately. No such event counts as an applied change.

## Reproduction

Use the private GPU lab in [DEPLOYMENT.md](DEPLOYMENT.md), with a fresh
`AB_DIRECTORY` such as `ab-trial`. Follow the locked desktop setup in
[DESKTOP.md](DESKTOP.md). Under `$root/$AB_DIRECTORY/desk`, stage the
same Node distribution, pinned packages, project, desktop lock and
`desk.sh`. Use the exact base runtime archive described in DESKTOP.
The SHA-256 of the sorted GNU sha256sum listing of the 11 files under
`FlagDive/` is
`fb6d296606b115e434f21e83840a4fd4f3aad3c4d23fbd482ec672bda8f0962a`.
Under `project/benchmarks/llada-live`, stage only the necessary actors and
device modules (`desk-run.cjs`, `xdesk.py`, `row-device.cjs`,
`turn-tape.cjs`, `ab-state.cjs`, `ab-turns.cjs`). No judge is required.
Place WAVs in `stimuli/<task>-0N/0K.wav` for cancel, pause and revise.
For overlap use the existing lab voices directory and naming for
`backchannelN-K.wav` and `interruptN-K.wav`. Use separate processes
and a new empty editor file on each trial.

From the private lab root, export the namespace and image from the
deployment guide and `AB_DIRECTORY`. Run `bash lab.sh serve` with the
output captured in `$AB_DIRECTORY/server.log`. Verify the full container
ID, install the desktop packages inside that disposable container as
described in DESKTOP and save installer output to
`$AB_DIRECTORY/install.log`. After the application startup marker, run
`bash ab-run.sh turns`. Order is A1 B1 B2 A2 A3 B3 B4 A4 A5 B5, each
with cancel, pause and revise. The optional `overlap` and `inline`
blocks require enough unused lease time or a separate idle admission.
Do not extend a lease or restart an already scored trial.

Collect each finished directory using `desk-report.py` from its parent
directory and verify transfer hashes. Score only the nonpilot JSONL
with `node benchmarks/llada-live/ab-score.cjs trials.jsonl` locally.
The judge requires the original recordings from the local fixture
manifest. Keep raw traces off public branches. P50 uses the sample
median, P95 the nearest rank. All latencies are in milliseconds.


## Results, January 1, 2027, CST

The [primary 30 trials](ab-multi.csv) ran 16:08:57–16:31:59.
The first unscored launch lacked the WAV digest import and stopped
before PCM. The second pilot held the file after one save but did
not receive an explicit cancel. Only the scored version defers the
denied call's result in B. It also uses the common 45 s decision limit,
followed by up to two drain units. Neither pilot is a scored retry.

| Evidence | Turn-A | Turn-B |
| --- | ---: | ---: |
| Complete media drain | 15/15 | 15/15 |
| Frames sent and accepted | 6,550 | 6,550 |
| Verified initial write | 10/15 | 10/15 |
| Tool requests / refusals / deferred denials | 40 / 29 / 0 | 51 / 40 / 10 |
| Correct file held without explicit cancellation | 3/5 | 3/5 |
| Reached first pause instruction | 3/5 | 2/5 |
| Explicit pause followed by resume | 0/5 | 0/5 |
| Reached first correction | 4/5 | 5/5 |
| Correct first edit proposed but rejected | 4/5 | 5/5 |
| Reached second correction | 0/5 | 0/5 |
| Strict first-attempt success | 0/15 | 0/15 |
| Unauthorized or stale saves | 0 | 0 |

Each arm has 14 deadlines and one rejected incomplete call. Both
pause-02 trials proposed a line number without text. Neither produced
an effect. Both pause-01 trials attempted to finish before writing a
line. Across all nine trials that reached a correction, the model
proposed the requested first-line replacement and the other three
values in order. The adapter rejected these proposals because the
separate observe authorization was missing. Some later decisions
were never exercised. In particular, an untriggered second correction
is not evidence of a failure to understand that correction.

| P50 / P95, ms | Turn-A | Turn-B |
| --- | ---: | ---: |
| First model audio packet from first WAV end (15 each) | 1224 / 1296 | 1230 / 1292 |
| First saved line read back from first WAV end (10 each) | 2894.5 / 2907 | 2896 / 2968 |
| Local fence from detected onset (10 each) | 40 / 40 | 40 / 41 |
| Correct edit proposal from correction end (4, 5) | 2145.5 / 2219 | 2138 / 2222 |

No completed edits, continuations or semantic cancellation times
can be reported. Each arm cleared ten active software queues.
The queue and the dispatch fence are not a speaker measurement.
The local clock measures WAV offsets including trailing silence.
No replays, reconnect recoveries, manual edits or model substitutions
were used. Small samples and repeated phrasing limit inference.

The first lab ran on two idle H100s from approximately 16:05:39 to
16:32:08 (about 0.88 GPU-hours including staging and pilot).
An in-service memory sample was 70,251 / 10,065 MiB. No tariff or
energy measurement was available. Both devices were released before
admitting the separate follow-up process.

## Follow-up blocks

All blocks retained the idle-device guard, isolated X11 permissions,
checkpoint and 10 Hz client of the primary block. Each had fresh inputs
from the same fixture set and no retries within a scored trial. The first
and second follow-up arms change the interface. They are exploratory
ablations, not part of the A/B receipt comparison.

- **I, 16:34:27–16:37:39**, actor `e014a5d`. Two trials reached both
  corrections. Trial 04 succeeded end to end. The first and second edits
  were verified 2,862 and 2,886 ms after their recordings ended, with
  the next line saved after 3,859 and 3,824 ms. The trial took 30.724 s
  through cutoff. Trial 01 committed the first change and two subsequent
  lines. It proposed the correct second change with revision 2. The
  refusal was early: the client had 25 complete units for a quiet
  boundary at 25.520 s. The actual second input had ended at 25.348 s.
  The other three did not start writing (premature finish, missing text
  and no tool). No instruction or contents were replayed by the harness.
- **J, 16:43:20–16:46:47**, actor `9c8fc94`. This arm alone in the first
  two follow-ups can hold a fully scoped edit for the end of the open
  model unit. It needs an already consumed post-speech denial in that
  unit, the same task and revision, a matching media offset, no new
  speech and a deadline of 1,250 ms. The previous edit is never retried.
  The local lab's MiniCPM-o adapter emits tool receipts with the input
  sequence before completed calls. Function-call output itself does not
  carry a unit ID. This guard is deliberately conservative.
  No J trial entered the wait path. Its effect remains unmeasured.
  Three first edits succeeded. Trials 01 and 03 skipped the next
  unwritten line, so the editor refused the later lines. Trial 04
  completed all six saves through two corrections. The model sent
  finish while the last write was in flight. Finish was refused, the
  file was correct, and strict success remained 0/5.
- **A/B overlap, 16:46:48–16:55:51**, actor `9c8fc94`. The first launch
  before this block produced ten invalid trials: playout was not notifying
  the input source. These traces are retained separately under
  `broken-trigger`. The runner was stopped, its last child finished, a
  packet wiring regression was added, and both arms were rerun from the
  beginning. This problem did not affect save-triggered tasks.
  In the corrected block all 20 trials drained the 10 Hz transport.
  13/20 had a type call missing text and exited unverified before an
  overlap could be triggered. This is a client observation. There is no
  raw decoder trace distinguishing model from parser. Seven active
  queues were interrupted, none restarted and no task was completed.
  All four triggered acknowledgments caused false playback interruption.
  The three requested mutes also stopped playback, but none continued
  the work. Report these denominators separately from first-attempt
  performance.

| Follow-up | First PCM packet | First verified save | First local fence | First edit | Next save |
| --- | --- | --- | --- | --- | --- |
| I | 1243/1309 (5) | 2899.5/2913 (2) | 40/40 (2) | 2826/2862 (2) | 3824.5/3859 (2) |
| J | 1221/1290 (5) | 2874/2906 (3) | 40/40 (3) | 2811/2885 (3) | 3881/3881 (1) |
| A, acknowledgment | 1651/1763 (5) | — | 39/39 (2) | — | — |
| B, acknowledgment | 1636/1764 (5) | — | 40.5/41 (2) | — | — |
| A, mute | 1695/1718 (5) | — | 39/39 (1) | — | — |
| B, mute | 1695/1717 (5) | — | 40.5/41 (2) | — | — |

Each cell is P50/P95 in milliseconds (observed count). For overlap,
A reached 2/5 acknowledgment and 1/5 mute triggers. B reached 2/5
of each. Both scored 0/5 on each task. Dashes mean missing measurements.
The test client consumes PCM blocks on a timer and drops them locally
during a hold. Audio packets do not have independent revision proof
in this study. Restart counts alone do not establish that audio after
reopening belongs to the new instruction. No audio was played on a
physical speaker or passed through a microphone.


**K, 16:55:55–16:59:41**, adds a single waiting finish slot. It requires
an independently verified device readback, server consumption of the
write result, a fresh frame, the same revision and no further speech,
with a 2,400 ms budget. Trial 04 demonstrates a false finish despite
these checks. A fourth-line proposal had been refused during the second
interruption. The model then requested a third-line replacement and
finish 1 ms apart. The queued finish passed after the replacement.
Only three rows were on disk. This is an invalid terminal action and a
failed trial. No audible success message is inferred. Do not deploy K.

Four first corrections succeeded in K, two trials reached a second
correction, and none completed strictly. First packet P50/P95 was
1225/1293 (5), first write 2895.5/2912 (4), first fence 40/40 (4),
first correction 2797.5/2884 (4), first continuation 3840/3883 (2).
One second correction was verified in 2860 ms. The second continuation
was missing. No J or K trial actually exercised the unit waiting slot.
The only deferred finish produced the failure described above.

[All follow-up rows](ab-follow.csv) distinguish the receipt arms
(A/B), inline (I), unit guard (J) and finish experiment (K). Use
`ab-run.sh inline`, `fenced`, `overlap` or `finish` as appropriate.
Order for I, J and K is 1 through 5. Stage `unit-fence.cjs` for J
and K and also `finish-barrier.cjs` for K. The J and corrected
overlap actor is pinned at `9c8fc94`. No model request was delegated
to MiniMax M4, Bison, GLiDE or GUI-Owl. The private namespace had no
external network, the actor used only the local MiniCPM-o websocket,
and service logs had no matches for the excluded decision models.
DSH reviewed code out of band. The second lease ran approximately
16:32:19–16:59:47 on two H100s, about 0.92 allocated GPU-hours
including startup and invalid launches. There is no measured tariff.
Both devices returned to zero allocated MiB and the namespace was empty.
The current data does not establish a reliable inline improvement or
justify deployment. Never credit a document hash as proof of task scope.

## Interrupted append guard

[Turn-L](ab-guard.csv), actor `5846f8c`, ran 17:03:19–17:06:31 CST.
Run `bash ab-run.sh progress` for its five correction trials. It keeps
one unverified next-line position when an append is refused during a
follow-up. It discards all proposed text. This position vetoes finish
until a new, authorized call saves that line and readback confirms it.
It cannot create a write or authorize resumption. A new field in the
receipt conveys the position. This is conservative for a bounded
continue-editing test. It neither knows document scope in general nor
handles a user deliberately reducing scope.

| Trial | Observation | Strict |
| --- | --- | --- |
| 01 | First change and continuation. Another append lacked authority. A finish with an outstanding line was refused. | Fail |
| 02 | Six verified edits, both targeted revisions, correct final bytes and explicit finish at 29.659 s. | Pass |
| 03 | Initial type call missing text. No follow-up triggered. | Fail |
| 04 | Both requested replacements committed. No new append for the final row. Deadline with three rows. | Fail |
| 05 | No tool, deadline, no follow-up triggered. | Fail |

First readback P50/P95 was 2901/2912 ms (3). The first audio packet
was 1235/1306 (5). First and second speech fences were 40/41 (3)
and 40/40 (3). The first correction was 2803/2881 (3), continuation
3806/3881 (3), second correction 2828.5/2849 (2) and continuation
3853/3853 (1). Trial 02 completed at 2799/3806 and 2849/3853 ms
for the respective edit/next-line pairs. The final follow-up lease
ran 17:01:11–17:06:39 on two freshly admitted idle H100s, approximately
0.18 allocated GPU-hours. Both devices returned to zero allocated MiB.
No extra model was enabled.

The later worktree correction also records the position when local
speech has ended but the server media watermark is still early. This
case was exercised with synthetic PCM, fake transport, a memory-only
device and the real Pi runtime. The test shows the old append is not
sent, the new revision can edit an existing row and a premature finish
remains refused. **No live trial is attributed to that later change.**

Across the three blocks there are 70 scored trial records with 25,720
accepted frames, zero logged stale or unauthorized saves, and one
incorrect terminal finish (K04). These are transport and safety counts
across different policies. There is no pooled success rate. The 10
broken-trigger records and two pilots are separate. Re-run the judge
against the private evidence before interpreting an individual sample.
Further work should prioritize valid first-call arguments, explicit
revocation and positive authorization on live overlap. The new edit
contract helped some turns reach the second interruption. It did not
establish safe general-purpose recovery or reliable task completion.
Unmodified upstream macOS, live acoustic input and the hybrid Live
plus MiniCPM-o arm are outside these blocks.
