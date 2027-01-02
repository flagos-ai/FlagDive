# Recovering an incomplete Live delegation

## What failed

The [prior C-X run](CACHE.md) used the official Live Web API, a
separate control lane, Agent-Venus-35BA3B for routing and desktop
decisions, and Pi for all editor submissions. On two requests to
continue, the control lane signalled a protocol error before routing.
On another request to pause it ran out of silent steps. We reran
the same audio in a read-only probe and then on independent desktops.

[Native parsing](https://github.com/inclusionAI/LLaDA3.0-Live/blob/4b77a081c4961773ef9ccb68ee59fcdae41bf46e/hf/llada_live_thinker/duplex_protocol.py)
keeps a delegation private until it sees the closing token. If a
turn ends with an open tag, the parser discards the pending payload
and reports `unclosed_delegation_at_turn_end`. This protects the
executor from partial commands. Our original desktop traces only
recorded the category. The detailed errors below come from a fresh
Live inference, not a reconstruction of the original tokens.

## Isolated speech probe

The [input generator](control-input.cjs) deduplicates the onset-aligned
[phase controls](PHASE.md) and adds ten alternate pause and resume
recordings. The [probe](speech_probe.py) uses one new greedy session
per recording and policy, with the official GUI preset as a starting
point. It records tag opening, turn end, closure and error type.
It allows four further 400 ms inputs after the detected endpoint for
observation. This is longer than the desktop drain budget. A closed
label alone says nothing about intent or authority.

The [180 observations](speech-probe.csv) include 27 distinct voiced
inputs and nine distinct endpoint lengths with forced zero PCM per
policy. Forced silence bypasses the voice gate and is a negative
control for the prompt. These sessions had no desktop or Venus access.
The label column is a truncated digest. No speech or protocol payload
is passed to the executor.

| Profile | Change | Closed / 27 | Invalid / 27 | Missing / 27 | Silent closed / 9 |
| --- | --- | ---: | ---: | ---: | ---: |
| query | Current endpoint hint | 21 | 4 | 2 | 1 |
| plain | Omit hint | 22 | 0 | 5 | 0 |
| delayed | Delay hint one block | 21 | 4 | 2 | 0 |
| quote | Literal control role, no hint | 21 | 2 | 4 | 0 |
| context | Literal role plus short status | 14 | 0 | 13 | 0 |

Query and delayed each also had one missing chunk-end error under
forced silence. The single silent closure asked to pause. In practice
the actor requires a speech boundary. We did not measure false
positive VAD with a physical microphone.

* Keys 18 and 20 reproduce the two failed requests to continue.
  Query opened a delegation at the endpoint and received a turn end
  before tag closure. Plain closed both. Key 25 exhausted Query even
  at four extra ticks. Plain delegated a wait at the endpoint.
* All five assent inputs yielded no closed request under Plain.
  Query preserved two and echoed part of its status into key 0.
  Removing the hint unconditionally loses valid speech controls.
  Neither the desktop writer nor the Venus JSON parser was in this
  path. The evidence points to Live output sensitivity to feedback.
  It does not establish a decoder implementation defect.

## Recovery contract

This is opt-in via `LIVE_REREAD=yes` for the saved-document experiment.
The adapter retains at most twelve onset-aligned PCM blocks of one
interruption, up to 4.8 s. Overflow discards the entire buffer.
The speaker, initial instruction, desktop effects and tool calls
never enter the buffer. The initial lane still has a two-step drain.

Only an isolated unclosed-tag error or an exhausted drain at the
exact endpoint with no emitted delegation qualifies. The
[bounded second read](speech_retry.py) uses one fresh upstream session,
the same weights and GUI instructions and no feedback hint. It
reprocesses the buffered PCM once and permits two silent steps.
It cannot repair tags. Early, empty, multiple, malformed or unclosed
outputs preserve the original failure. Controls arriving beyond the
endpoint do not get this fallback.

The client checks the endpoint and keeps the speech fence raised.
A replacement cannot start a new goal, amend the original or resume
from an active job. It may request a pause or cancellation. When
already paused it can acknowledge without granting work, or request
continuation with a fresh Venus decision and a quote covering the
entire delegation. The saved prefix, revision, fresh image, proposed
line and on-disk result must still pass their usual checks. First
pass excludes both additional control decoding and planner retries.

## Matched desktop results

The [comparison](reread/pairs.csv) uses the same isolated X11 and
Mousepad setup, 10 Hz images, synthetic Mandarin, software sink,
upstream weights, disabled Venus processor cache and independent
file judge as the preceding study. One four-line job per trial.
The original and new blocks ran sequentially in separate service
lifetimes. The first new variant trial was cold. Audio hashes and
sample counts match up to the first missed trigger. A later clip
that was never played counts as missing. These are development
examples, and one speaker repeats across all four blocks.

The [variant](reread/saved-variant.csv) block improved final
continuations from 2/5 to 5/5. Only 1/5 passed without recovery,
down from 2/5. Indices 1, 2 and 4 received unclosed delegations on
the continuation and required 794, 574 and 861 ms for a fresh
decode. Index 4 had previously passed and also passed in the
separate speech probe. The outputs were not perfectly repeatable.
Index 5 used 660 ms to recover a pause after drain exhaustion and
then received the continuation for the first time.

The extra work is synchronous in the isolated inference worker.
After the four successful second reads, subsequent steps reached
peak queue times of 711, 470, 759 and 497 ms. The first cold
trial also had a larger queue spike before the reread. Delivery
of every chunk does not imply uninterrupted real-time playback.

The [paused assent](reread/saved-aside.csv) block still passed
2/5 strictly, with 3/5 correct files. No dispatch occurred before
the explicit continuation. The first assent echoed status again
and counted as a pause. All four later submissions, including
finish, failed the judge's assent requirement despite following
explicit permission. These are the four outside-contract entries.
Index 3 still had no delegation after a 539 ms second read.
Index 5 failed outside the eligible recovery path. Neither
triggered the final recording. No response was manufactured.

The [cancel](reread/saved-stop.csv) block retained just the first
verified line 5/5 times. No second reads or further edits occurred.
The final clip to cancellation cutoff took 1354 / 1396 ms compared
with 1345 / 1432 ms previously.

The [standard continuation](reread/saved-serial.csv) block stayed
at 5/5 first pass. No clip needed a second read. In the 20 new
runs the judge checked 72 distinct Pi submissions. All 1240 input
chunks were accepted and returned. No stale submission, stale
effect, stale readback or false finish was observed. The judge
rejected 322 altered successful traces.

Times below are nearest-rank P50 / P95 in ms. First packet and first
verified line are relative to opening end. Block is measured from
detected interruption onset, sink stop from pause clip onset. Next
save and finish are measured from continuation end and restricted
to strict successes. At five attempts P95 is the maximum.

| Block | First → strict | Packet | First line | Block | Sink stop | Next save | Finish |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Variant before | 2 → 2 / 5 | 902 / 1032 | 3323 / 3453 | 40 / 41 | 41 / 60 | 1418 / 1865 | 3010 / 3475 |
| Variant after | 1 → 5 / 5 | 980 / 1041 | 3403 / 5307 | 40 / 41 | 42 / 62 | 2349 / 3546 | 4026 / 5345 |
| Assent before | 2 → 2 / 5 | 905 / 1031 | 3320 / 3472 | 40 / 40 | 61 / 62 | 1672 / 1727 | 3204 / 3415 |
| Assent after | 2 → 2 / 5 | 901 / 1025 | 3324 / 3466 | 40 / 41 | 61 / 62 | 1730 / 1754 | 3330 / 3440 |
| Cancel before | 5 → 5 / 5 | 907 / 1044 | 3329 / 3868 | 40 / 41 | 61 / 62 | — | — |
| Cancel after | 5 → 5 / 5 | 901 / 1027 | 3318 / 3494 | 40 / 40 | 61 / 61 | — | — |
| Serial before | 5 → 5 / 5 | 977 / 1040 | 3406 / 5307 | 40 / 41 | 61 / 62 | 1487 / 2361 | 3115 / 4115 |
| Serial after | 5 → 5 / 5 | 896 / 1027 | 3315 / 3475 | 40 / 42 | 62 / 63 | 1490 / 1686 | 3182 / 3283 |

Only variant indices 3 and 4 succeeded under both conditions.
Paired next-save times increased by 83 and 784 ms. More completed
jobs do not imply faster successful jobs. The serial baseline
included the original cold start. New serial ran warm.

## Different synthetic control voice

The ten trials share the same five original Tingting openings.
Only the control clips change to the macOS Meijia voice at rate
205, using the exact five wording pairs. This voice was held out
from the speech probe. The wording was previously seen. Within each
pair we use identical inputs up to the last common trigger and
independent desktops. Odd indices start with reread disabled. Even
indices start enabled. The services were already warm. This tests a
change of synthesizer and locale on control turns, not a human speaker.

Both [disabled](reread/speaker-no.csv) and [enabled](reread/speaker-yes.csv)
finished 5/5. First pass was 5/5 and 4/5 respectively. Enabled index 3
needed a fresh planner decision after a scope veto at step 4. No trial
in this block invoked a second voice decode. The [paired timing](reread/speaker-pairs.csv)
deltas do not estimate a recovery benefit. The same recordings with a
different synthesis voice did not reproduce the previous failures.

| Mode | Packet | First line | Block | Sink stop | Next save | Finish |
| --- | --- | --- | --- | --- | --- | --- |
| Off | 900 / 1025 | 3328 / 3483 | 40 / 41 | 41 / 41 | 1926 / 2281 | 3611 / 3938 |
| On | 898 / 1030 | 3328 / 3473 | 40 / 40 | 41 / 42 | 1944 / 2285 | 3889 / 3986 |

All 302 and 303 chunks returned respectively. Each condition recorded
20 saves and five finishes. Neither recorded stale effects, stale
submissions, stale readbacks, out-of-scope dispatches or false finishes.
The offline audit rejected 90 altered traces per condition.

## Decision and resource use

Keep the second read opt-in for the isolated experiment. It improves
recovery for one set of explicit commands but introduces queueing
and does not fix short assent loss. Test a separate clock for
read-only recovery before enabling this in interactive use. A new
utterance must invalidate any pending read. An ambiguous reply
while paused should keep the pause and request clarification.
No physical speaker, live microphone or unchanged macOS example
was evaluated in these trials.

The Live-only probe peaked at 16,757 MiB of PyTorch allocation on
one H100. It took about 0.06 GPU hours including setup. The separate
desk block used one H100 for Live and two for Venus. Monitor ages
were 894 and 1145 seconds respectively, about 0.88 aggregate GPU
hours, including startup. Before shutdown the devices showed 29,907
MiB for Live and 78,673 MiB each for Venus. No monetary rate was
available. Neither desktop container had IPv4 routes. The only
planner socket returned 184 successful chat completions and zero
HTTP 500s. No M4, Bison, GLiDE, MiniCPM-o or GUI-Owl requests were
observed. The probe and both services exited. The private namespace
was empty and all three GPUs returned to zero allocated memory.

## Reproduction

Follow [the isolated deployment](DEPLOYMENT.md), [short control
probe](BRIEF.md) and [prior cache setup](CACHE.md). Use separate
lab directories and the same model pins. No additional packages
are required. The public CSV summaries run without access to the lab.
The byte comparisons below require the private recordings and logs.

* Create the source JSON with `node control-input.cjs` and stage it
  as `lane.json`. Use `speech_probe.py` as the probe's `lane_probe.py`
  alongside the split wrapper, `brief_control.py` and the prior
  [phase sweep](PHASE.md) WAVs. Add the ten variant WAVs to the
  temporary stimuli tree. Run in a fresh offline Live container
  with no actor. Save the lines beginning with `CTRL ` in order,
  stripping that prefix. No raw payload is published.
* Copy `speech_retry.py` alongside `split_web.py` before starting
  the isolated Live Web service. Use the same pinned upstream API
  and the cache-off profile for Venus. Use the actor at `a1d42aa`
  for variant and assent, followed by `bcdfbb0` for stop and serial.
  The second version adds support for the cancellation block's
  parallel profile and prevents speculation on second reads. The
  first version admits serial only. Neither speculative branch was
  exercised on the four successful continuation recoveries.
* Use the launcher at `bcdfbb0` with `LIVE_REREAD=yes` and
  `bash rows-run.sh` on saved-variant, saved-aside, saved-stop and
  saved-serial in that order. For the second voice run
  `node fixtures.cjs --speaker` locally, then stage only its numbered
  WAV folders under the private desk's speaker directory. For each
  index call `LIVE_REREAD=no bash rows-run.sh saved-speaker "$i"`
  and the same with `yes`, reversing order on even indices.
* Use `desk-report.py` on each new trial directory. Verify transferred
  hashes and keep reports ordered by index per arm. The opening
  rows and semantic reference stay with the offline judge. The
  [pair checker](speech-pairs.cjs) compares settings, shared PCM
  digests, durations, task IDs and outcomes. It retains unmatched
  endings and computes latency deltas only for common successes.

```bash
cd benchmarks/llada-live
set -eo pipefail
python3 -B prefix-summary.py reread/saved-*.csv reread/speaker-{no,yes}.csv
d=../../.build/live
node control-input.cjs | cmp - "$d/sp1-lane.json"
python3 -B speech_projection.py "$d/sp1-lane.json" "$d/sp1-report.log" | cmp - speech-probe.csv
arms=(saved-variant saved-aside saved-stop saved-serial)
for arm in "${arms[@]}"; do
  node prefix-score.cjs "$arm" "$d/reread/ps1-all-$arm.log" | cmp - "reread/$arm.csv"
done
node prefix-audit.cjs "$d/reread" "${arms[@]}"
node speech-pairs.cjs "$d/cache-off" "$d/reread" | cmp - reread/pairs.csv
for mode in no yes; do
  node prefix-score.cjs saved-speaker "$d/speaker-$mode/ps1-all-saved-speaker.log" | cmp - "reread/speaker-$mode.csv"
  node prefix-audit.cjs "$d/speaker-$mode" saved-speaker
done
node speech-pairs.cjs "$d/speaker-no" "$d/speaker-yes" speaker | cmp - reread/speaker-pairs.csv
```
