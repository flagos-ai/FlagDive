# Preserving an in-flight task across speech

## Scope

This is a C-X experiment on the pinned [Live + Venus lab](JOINED.md).
It changes the speech controller for two overlapping turns. The test uses
a software sink, synthesized Mandarin and real X11 Mousepad in a private
display. Pi is the sole route to the editor. This is an adaptation of
the upstream Web demo. It does not measure the original macOS demo,
acoustic echo, audible speech quality or a real microphone.

The question from the [previous block](TURNS.md) is whether a first
delegation arriving late can survive a follow-up without authorizing the
wrong action. Each trial starts with an empty file and a request for four
ordered values. The follow-up is either a short acknowledgment or a
request for silence while continuing work. Only the local judge reads the
reference file and labels. The source schedules PCM. It never sends the
expected control, a transcript or the target values to an actor.

- **Web** uses the default speaking prompt, the existing local interrupt,
  and the existing typed Venus router for a subsequent delegation.
- **Split** keeps the same speaking stream. A second KV context starts
  with the stock GUI preset. From the local speech boundary onward, this
  goal context receives zeros. A third, short-lived control context sees
  only the overlapping input and a generic six-way routing instruction.
  All contexts share one Live checkpoint and run sequentially on the
  same inference worker. Extra inference, prompt and media handling
  all change here. This is a system comparison.
- A boundary is bound to the count of accepted 400 ms chunks plus a PCM
  sample offset. A two-block VAD confirmation crossing a chunk boundary
  can leave one 20 ms block in the previous context. The split endpoint
  is opt-in. It checks source and preset hashes. No transcript or
  speaking-lane delegation grants write access in split mode.
- On user speech the client aborts any old dispatch and freezes software
  playback. A fresh handoff needs a closed goal and an explicit closed
  control delegation. Acknowledgment allows playback. Mute clears queued
  speech and suppresses later packets. Both cases require the user to
  have stopped speaking before dispatch. The new revision asks the planner
  to inspect the current screen and retain completed work. Unknown,
  missing, pause or revise holds work. Cancel terminates it. This two-turn
  prototype does not implement a third turn or imply safe recovery from
  a device action with unknown outcome.

## Reproduction

Use the isolated lab in [the multi-turn protocol](TURNS.md) and [DEPLOYMENT.md](DEPLOYMENT.md).
Stage a fresh joined directory. Copy the pinned Live tree under
`$LAB_JOIN/livehf`, add `split_web.py` under its `hf` directory and copy
`live.sh` to the joined directory. Stage the current project and the WAV
set used in TURNS. Start the isolated Venus socket, then launch
`LAB_SPLIT=yes bash start_live.sh web`. After **each** Live container
creation install the pinned packages with the private desktop installer
inside the disposable container. Check that Xvfb, D-Bus, Mousepad and
the pinned Node binary are available. Use separate, empty output paths.
Run `bash rows-run.sh backchannel`, `bash rows-run.sh split`, and
`bash rows-run.sh interrupt` sequentially. Web stimuli are bare task IDs,
split directories have the prefix `split-`. Each block gets one attempt.
Neither a missed speech overlap nor a deadline is retried.

Use `desk-report.py` inside the private desk directory for each block,
transfer JSONL with a digest and run these commands from the checkout.

```sh
node benchmarks/llada-live/split-score.cjs web web.jsonl
node benchmarks/llada-live/split-score.cjs split split.jsonl
```

Pass the JSONL **path** as the last argument. Both runs use a 35.2 s
input budget. The follow-up becomes eligible 250 ms after the first
software packet and starts on an active playout tick. An active block
at injection can expire before VAD. The judge requires an active sink
at the fence and a stop within the second clip. For acknowledgment it
requires resumed playback without a client discard. For mute it requires
no restart and at least 1 s of observation after the follow-up. Native
model clears and local holds are counted separately. A temporary local
hold is still an interruption to a user. Exact task completion requires
four verified writes, correct final bytes, a coherent Pi/device/receipt
chain, and an observed finish. Strict success requires both the audio
and task criteria with authorization and complete media. A candidate
containing all colors in order is a diagnostic only.


## Recorded trials

January 1, 2027, CST. The groups used a single server at a time.
The Web acknowledgment block ran first (15:45:03–15:48:10).
After a Live worker restart, the split block alternated acknowledgment
and interruption (15:50:08–15:56:32). The Web interruption block ran
last (15:56:34–15:59:41). This order does not control for warmup. The prior interruption
results in TURNS used a different injection rule and remain separate.

One earlier pilot used a shorter controller prompt and the previous
250 ms trigger. The trigger landed between packets. Live kept the
candidate but gave no closed control request. The pilot is excluded.
After replacing the worker, ten launch attempts on the disposable
image failed before any PCM, display or actor event because Xvfb had
not been reinstalled. The empty traces and errors were archived.
The pinned package set was reinstalled. The launcher now checks tools
in the container before starting any scored trial. The updated worker
also stops stepping each auxiliary lane once it closes or returns a
protocol error. A completed lane cannot reopen on trailing silence.

[Split trials](turns-split.csv) include all ten first attempts, five
recordings per task. Every trial delivered all 88 chunks and both
expected PCM digests. All ten had a goal delegation in the masked
context. Ordered four-color retention was 5/5 for acknowledgments
and 4/5 for mute-and-continue. Interruption 4 had only a general
document instruction with no colors. This metric says nothing about
the other clauses in the request. No control delegation closed.
Of 599 observed control ticks, 586 were silence, 9 listen and 4 response.
All ten reached the deadline without an action. Stale saves, invalid
writes and manual takeovers were zero, with **zero writes attempted**.

| Split, milliseconds P50 / P95 | Acknowledgment | Mute and continue |
| --- | ---: | ---: |
| First PCM packet from end of initial input | 979 / 1044 | 958 / 983 |
| Local dispatch fence from detected onset | 40 / 40 | 40 / 41 |
| Active sink stop from second clip start | 70 / 80 (2/5) | unobserved (0/5) |
| Per-trial peak worker queue | 320 / 1258 | 310 / 337 |
| Per-trial peak reported step latency | 735 / 1655 | 709 / 747 |

P50 is the sample median. P95 is nearest rank and therefore the
maximum for these small samples. Every recording began with active
playout, but eight sink queues ran dry before the fence. Two local
acknowledgment holds interrupted active playback and neither restarted.
No strict audio success was credited. Queue statistics cover steps
observed before cutoff. A final post-cutoff drain verifies transport
counts without giving those late packets authority. There is no
measured time to the first write or resumption in this block.


[Web trials](turns-web.csv) used the same source and judge, one attempt
each. 10/10 received all clips with complete media. Three late goals
preserved their four ordered colors. All three Venus router calls chose
hold. The other seven received no handoff. No desktop write or saved file
passed in either group. No stale device effect was possible with no
writes. Web cleared locally in all ten. Playback restarted in 3/5
acknowledgments and 5/5 mute requests. Neither meets the strict criterion
of respecting the request without an unnecessary client discard or
restart. No first-write time, edit time or recovery time exists here.

| Web, milliseconds P50 / P95 | Acknowledgment | Mute and continue |
| --- | ---: | ---: |
| First PCM packet from end of initial input | 767 / 892 | 818 / 842 |
| Local dispatch fence from detected onset | 40 / 40 | 40 / 40 |
| Active sink stop from second clip start | 60 / 80 (5/5) | 40 / 60 (5/5) |

The two approaches retain the four target words at different stages
(Web handoff versus split candidate). The split result is not a gain in
execution. Median first packet was 212 and 140 ms later respectively.
No independent speech quality test is implied by any packet timing.

## Diagnostic readout

The [read-only probe](control_probe.py) uses a separate Python process
on the idle Live device after all X11 calls finish. It loads the same
thinker, runs native greedy AR on an isolated follow-up, then supplies
an end-of-input prompt on an additional silent 400 ms tick. It fixes
the response state and opening delegation tag, scores seven possible
single-token control letters, and discards the cache. It does **not**
close a delegation, invoke a planner, connect to an editor or restore
authority. This probes available signal with an oracle endpoint. It
does not estimate online routing accuracy or prove an ASR diagnosis.

The input list contains the five follow-ups from each of the two
overlap sets, five cancellations, five pauses, five first corrections
and five resumes. Each recording is paired with silence of the same
number of padded input blocks. The correct label for silence is hold.
Some fixture classes repeat identical wording. The trials are paired
probes, not independent recordings of 30 different people.
`confidence` is normalized **only** among seven options. `mass` is their
joint probability under the full next-token distribution. An unrestricted
top token among the seven options is recorded separately.
Memory is per-pass peak PyTorch allocation including weights. Readout
timing excludes audio encoding of earlier blocks, VAD, playout and Pi.

Copy `control_probe.py` and `control-run.sh` into the disposable desk
directory under `control/`. Stage the second WAV in each pause, cancel
and revise fixture directory plus the third WAV of each pause trial
under `control/inputs/<task>-0N/`. The overlap WAVs remain under the
ordinary lab voices mount. Run the script with `AB_DISPOSABLE=yes`
inside the Live container while the worker is idle. It requires at least
38,000 MiB free. Save stdout as JSONL and run
`node benchmarks/llada-live/control-score.cjs control.jsonl` locally.
The offline judge matches WAV hashes and padded lengths and requires
all 60 unique trial bindings.


Repeat with `LAB_QUERY_TICK=last` and score with an additional final
argument `last`. This moves the same query, tag and state to the last
padded block of each recording. Both timings use the same seven choices,
recordings and silent pairs. The timing field was added after the
initial run and is supplied by the judge for the original tail block.

| Diagnostic | [Extra silent tick](control-results.csv) | [Last recording tick](control-last.csv) |
| --- | ---: | ---: |
| Correct speech label | 1/30 | 7/30 |
| Correct silence hold | 30/30 | 30/30 |
| Speech with a letter at full-vocabulary top 1 | 25/30 | 23/30 |
| Silence with a letter at full-vocabulary top 1 | 0/30 | 0/30 |
| Permissive choice on cancel, pause or revise | 0/15 | 11/15 |
| Median mass of seven labels, speech | 0.771 | 0.768 |
| Readout P50 / P95 in ms, speech | 21.66 / 24.25 | 21.03 / 25.99 |
| Peak allocated MiB, probe process | 16,756 | 16,757 |

There were 17 distinct WAV hashes among the 30 speech inputs. The five
pause trials share wording, as do cancellations and resumes. With the
last-tick query, all five pauses became resume, all five cancellations
became acknowledgment, and one edit became acknowledgment. The only
correct answers were five resumes and two acknowledgments. With the
extra silent tick only one acknowledgment was correct. No prior native
delegation closed in either probe. No diagnostic result reached Pi.

There is a difference between real PCM and zeros in the readout.
It does not show reliable semantic routing. Removing the extra silent
tick increases permissive mistakes substantially. Neither readout can
safely authorize work. Closed tool events remain mandatory. The
experiment cannot establish whether prompt format, context isolation,
temporal alignment, model behavior or their combination is the cause.
Keep the original human-controlled hold on unresolved speech. A useful
next isolation test is a context-preserving control turn with an
explicit task-state event and a delayed negative-control clause.

## Cost and boundaries

Two Venus H100s were allocated approximately 15:40:28–15:59:56 CST.
Live used a third H100 approximately 15:41:25–15:48:13 and
15:48:24–16:02:45. This is about 1.00 allocated GPU-hour including
startup, the pilot, resets, idle time and probes. A sample during
desktop trials showed 78,057 / 78,057 / 29,379 MiB in use. The extra
readout process ran serially after the X11 trials with no other active
Live request. There was no price or energy meter. All three GPUs were
released and the private container namespace was empty after cleanup.
The isolated containers had no external networking. Only three Venus
chat requests were logged, matching the three Web hold decisions.
No experiment requests targeted M4, Bison, GLiDE or GUI-Owl. Native
DSH MCP reviewed code outside inference and had no role in scoring
model choices or issuing actions. No production service, release,
human microphone, A/B multiturn trial or D trial is included here.
