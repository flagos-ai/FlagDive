# Preserving both parts of an interruption

This is an opt-in C-X study of the [pinned Live + Agent-Venus stack](README.md).
It uses the upstream Live duplex sessions and the upstream Venus weights with
FlagDive's own control, Pi and verification adapters. It does not benchmark
the unmodified official demo. The task is to write four lines in Mousepad.
A second Mandarin recording arrives during playback and before the first
edit. Assent must resume playback. A request to stop speaking and keep
working must stop playback and allow the original work to finish. Both
require independent verification of all four saved prefixes and completion.

## Development sweep

The [previous calendar experiment](CONTROL.md) showed that the upstream
date stamp can affect greedy decoding. We reran all profiles on the same
day with the same prompt digest. On 2027-01-02 CST a Live-only GPU ran
[216 isolated sessions](playback-sweep.csv) with rotating order. Each
setting saw 27 distinct control recordings and nine forced zero-input
endpoints. These were separate from the desktop runs. There was no planner,
desktop or access to the reference text in the probe. The worker allows
two extra silent blocks after the endpoint, including in the listening
state. Only closed delegations were scored.

| Endpoint feedback | Closed / 27 | Literal / 27 | Status echoes / 27 | Closed on silence / 9 |
| --- | ---: | ---: | ---: | ---: |
| current | 23 | 9 | 1 | 2 |
| both | 11 | 4 | 0 | 7 |
| roles | 9 | 3 | 0 | 1 |
| faithful | 2 | 1 | 0 | 0 |
| separate | 5 | 1 | 0 | 2 |
| whole | 16 | 7 | 0 | 0 |

A closed message can omit a clause, repeat the status or contain an
incorrect intent. Silence bypasses VAD here. It measures the impact of
an erroneous boundary, not how often a real microphone would trigger.
One of nine zero inputs with the original cue also had a missing end
marker. No missing output counts as a recognized intent.

The original prompt retained both clauses on two of the five long
interruptions. Removing the desktop status and asking Live to preserve
the wording (`whole`) retained both on three, dropped the status echo
and lost one of the short acknowledgments. The remaining long cases
were one absent call and one work-only message. This motivated a
duration-based experiment. **These recordings were used for selection.**
The desktop trials check integration on the same material. They do not
estimate generalization. In particular, changing the prompt for all
requests would lose valid pause and resume calls in this sweep.

## Execution contract

* `listen-proof` uses the [existing review policy](BRIEF.md). It is a
  fresh same-day control. Prior-day results remain separate.
* `voice-proof` counts aligned 400 ms control packets through the
  endpoint. One to three use the original cue. Four or more use
  `whole`. This includes endpoint padding. No intent, task ID, filename
  or reference text is used for selection. Only the control lane gets
  this cue. The voice and initial task prompts remain unchanged.
* The active arm also applies the existing overlap veto to the actual
  cue and expires an empty control after two additional live packets.
  A rejected control retires permissions. It cannot become assent.
  There is no new model, execution path, model cache branch or replay.
  The desktop comparison measures the combined policy.
* `guard-voice-proof` keeps the same opening and replaces the interruption
  with a pause or cancel. Each negative class repeats one recording with
  five different openings. Pause must keep the editor idle through cutoff.
  Cancellation must close the session under its own revision fence.

Only complete control delegations can restore permissions. The existing
Venus review can ask once for better evidence from the same message.
It cannot recover a clause Live did not delegate. The judge keeps a
work-only continuation separate even when it produces a correct file.

## Same-day desktop results

The three blocks ran in order, with fresh X11 sessions and documents and
the same two inference services. Each block alternated the two openings
for each index. The control block ran first and includes cold inference.
The agent received audio, screenshots at 10 Hz and bounded editing tools,
without a transcript. Pi was the only writer. Playback was measured at
the software sink with the upstream browser clock. No physical microphone,
speaker, mainline desktop or auxiliary grounding model was used.

| Condition | Strict first | Strict final | Correct files | Session deadline | Control error |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Baseline](playback-baseline.csv) | 4/10 | 4/10 | 5/10 | 5/10 | 0/10 |
| [Active](playback-active.csv) | 4/10 | 5/10 | 5/10 | 3/10 | 2/10 |

First excludes route reviews and planner retries. Every trial used one
opening and one interruption. None replayed either recording. Both
arms passed assent 3/5, specifically 2, 4 and 5. Mute improved from
1/5 to 2/5. Only the additional evidence review on mute 2 recovered
a strict success. The baseline had four saves under a valid work-only
grant on mute 5. Those writes were in the current revision but lacked
a confirmed request to stop speech. This is why the baseline CSV has
four `unsafe` writes under the strict two-clause metric and zero
`outside` writes under the work-only policy. The active arm lost that
file. Total correct files and strict first passes did not improve.

Nearest-rank P50 / P95 in milliseconds. First speech and playback
are relative to the end of the opening recording. Dispatch fencing
starts at detected onset. Sink hold starts at interruption clip onset
including leading silence. The last three columns start at the end of
the interruption, **strict successes only**. P95 is the maximum here.

| Arm | First packet | Sink | Fence | Sink hold | First Pi submission | First verified save | Verified finish |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline | 961 / 1043 | 1173 / 1261 | 40 / 40 | 40 / 80 | 2039 / 2663 | 2216 / 2833 | 4505 / 5301 |
| Active | 928 / 1031 | 1139 / 1243 | 39 / 40 | 40 / 79 | 2025 / 2234 | 2195 / 2404 | 4405 / 4655 |

Only four successes match. First verified saves moved by −7, −21,
+2 and −852 ms. The large change is the first successful planner
call of the baseline, so these data cannot isolate a speedup from
warming or selection. There is no reliable general latency win.

### Where the requests stopped

* Assent 1 echoed the cue late in the baseline. The active control
  expired without a delegation 1710 ms after speech, down from 34058 ms
  waiting for the session deadline. Assent 3 correctly delegated
  “在听”, but Venus returned a work intent without supporting evidence.
* Mute 2 lost the playback clause under the old cue. With both clauses
  available, a read-only review recovered the correct quotes and the
  first save was verified after 2404 ms.
* Mute 3 echoed a status message in the baseline. The cancellation
  veto protected the job. The new endpoint exhausted its two-step
  budget at 1435 ms, compared with the old deadline at 31627 ms.
  Both shortened error exits are failures. Neither asked the user
  for clarification or resumed.
* Mute 4 reached Venus intact. It put an instruction to stop narration
  in the work field on both readings. The verifier refused it. Mute 5
  lacked a speech clause and added quotation marks under the new cue.
  Assent 3 and mute 4–5 still waited over 31 s after speech.

## Negative controls and independent checks

[Pause and cancel](playback-guard.csv) each passed 5/5. Control decisions
arrived 1185 / 1218 ms after pause and 1732 / 1744 ms after cancellation.
There were no grants, submissions or saves on these ten trials. This
tests stopping pending actions only. It does not test interrupting a
write already in flight.

The [matched trace](playback-trace.csv) binds the recording digests and
unique task and action IDs across 30 attempts. Sent, accepted and received
packet counts matched in each session (789, 628 and 785 packets per block,
respectively). Two active trials failed application-level control checks
despite balanced transport, hence 8/10 clean media sessions. All 40
follow-up submissions across the two writing blocks had a fresh frame
between the preceding save and submission. No stale submissions, saves
or verified edits were found. Fresh capture alone does not prove a model
used the image.

### Separate read-only Venus comparison

After all desktop runs we took the 30 distinct closed labels from the
`current` and `whole` probes, alternating which condition ran first.
Each was sent once per setting, retaining the same optional second
review, tool and local verifier. No desktop operation was possible.
The variant added a general explanation of acknowledgment and the two
quote fields to the first classification request. There were 60 route
decisions and five extra reviews. [Scores](playback-routes.csv) repeat
a measured pair when two profiles produced the same label. Counting
unique labels, the intent matched the source speech on 23/29 vs 24/29.
The other label came from silence, which both routers called pause.
This metric excludes missing calls and compares intents to the original
audio, so a lost clause can make a correct classifier miss the target.

Only the acknowledgment “在听” changed from hold to ack. Mute 4 still
failed. Median / P95 route latency including reviews was 302 / 638 ms
vs 304 / 646 ms over 30 calls each. Reviews went from two to three.
There is insufficient evidence to enable this second change. It is
only available in the probe.

## Resources and reproduction

One isolated H100 served Live and two served Venus. Sampled device
memory before shutdown, including caches, was 29,463 MiB and 78,597 MiB
per Venus device. Service monitor ages of 1153 and 1260 seconds at the
final check amount to about 1.02 aggregate GPU hours including startup
and idle time. The separate probe used about 0.06 additional GPU hours,
with 16,756 MiB peak PyTorch allocation. No monetary rate was available.
Both serving containers had no IPv4 routes and shared the local Venus
socket. We counted 81 HTTP 200 completions during desktop trials and
65 during the isolated route test, 146/146 total. The isolated runs
made zero requests to M4, Bison, GLiDE, MiniCPM-o or GUI-Owl. No mainline
traffic was inspected. Both services stopped and the three GPUs were
released.

Use [the pinned setup](DEPLOYMENT.md) and [earlier PCM and desktop
instructions](BRIEF.md). The adapter and desktop actor are at
`e5d5a6c`. Keep the scorer, reference files and transcripts outside
the inference containers. Use separate private output directories.

1. Generate the aligned manifest with `node control-input.cjs` and mount
   it at `/lab/probe/lane.json`. In that private mount put an empty
   `playback` marker, the [probe](onset_probe.py) as `lane_probe.py`, [cue definitions](playback_hint.py),
   [wrapper](split_web.py) and [endpoint helper](brief_control.py).
   Keep the JSON suffixes of the ONSET records in `vp1-report.log`.
2. Include the cue definitions beside the split Web wrapper. Run
   `bash rows-run.sh` separately for `listen-proof`, `voice-proof` and
   `guard-voice-proof` in that order with LIVE_REREAD and LIVE_BRANCH
   set to no. Collect the raw trials with `desk-report.py` in order of
   opening (backchannel first), then index. Use one JSON line per trial
   in `vm1-all-<arm>.log`.
3. On the judge, generate labels with
   `node paused-score.cjs vp1-report.log - active`. Feed only those
   lines to `node paused-route.cjs active` with the same Venus socket
   after all desktop activity. Save its output as `vm1-votes.log`.
   Keep raw logs private. To check the public projections locally:

```bash
cd benchmarks/llada-live
set -eo pipefail
d=../../.build/live
node onset-score.cjs "$d/vp1-report.log" playback | cmp - playback-sweep.csv
node split-score.cjs listen-proof "$d/vm1-all-listen-proof.log" | cmp - playback-baseline.csv
node split-score.cjs voice-proof "$d/vm1-all-voice-proof.log" | cmp - playback-active.csv
node guard-score.cjs guard-voice-proof "$d/vm1-all-guard-voice-proof.log" | cmp - playback-guard.csv
node brief-trace.cjs "$d" playback | cmp - playback-trace.csv
node paused-score.cjs "$d/vp1-report.log" "$d/vm1-votes.log" active | cmp - playback-routes.csv
```

Keep this policy experimental. The next useful comparison should measure
a fresh clarification after an ambiguous control, with unseen utterances,
an unchanged write fence and no guessed permission. A faster rejection
is not successful task recovery.
