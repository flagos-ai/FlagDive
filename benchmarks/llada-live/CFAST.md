# C-X · Live with Agent-Venus on an isolated desktop

This follow-up compares paired synthetic Mandarin recordings with the earlier
[GUI transfer](JOINED.md) and [turn experiments](TURNS.md). All decisions in
these trials came from the two C models and the stated local admission rules.
This is an adaptation of the [pinned example](https://github.com/inclusionAI/LLaDA3.0-Live/tree/4b77a081c4961773ef9ccb68ee59fcdae41bf46e/examples/agent_venus).
It measures Linux X11 with constrained tools. The unmodified macOS example,
microphones, acoustic playback and open-ended desktop use remain untested here.

## What changed

- Keep the official Live Web server, native 400 ms PCM stream and GUI preset.
  Keep Agent-Venus-35BA3B in vLLM, TP2, prefix caching, non-streaming,
  no thinking, one closed action per view. Opt in with `FD_GRAPH=decode`
  to capture decode only at sizes 1, 2 and 4. Eager remains available.
  This adds no inference model or runtime dependency.
- A single Pi runtime owns writes. On row edits the worker asks permission
  separately before paste and save. Losing permission in between leaves a
  dirty document and blocks completion. The independent judge requires a
  chain of receipts, readbacks, correct bytes and valid revisions. A race
  inside an already authorized OS command remains possible.
- In overlap trials, the existing split adapter uses separate Live session
  states under one set of weights. Voice keeps running, the original GUI
  session hears no future instruction and a new control session hears only
  the interruption. The new profile uses the official GUI prompt on that
  session and injects a single generic control request via the native
  `step(prefix=...)` at the end of detected speech. No task description,
  target contents, transcript or expected intent is injected.
- In the routed block only, a closed control delegation in free language
  can go to the same Agent-Venus for one constrained intent call, without
  screenshots or action tools. A fresh acknowledgment or mute-and-continue
  can release the original closed goal once. A fence aborts pending calls.
  Unknown, ambiguous, missing or out-of-date decisions cannot unlock edits.
  The split implementation covers **one** overlap, not a general dialog.
  A semantic misclassification can still release the wrong permission.

## Timing and correctness

Times are nearest-rank P50 / P95 in milliseconds from the end of the relevant
waveform. At five trials P95 is the maximum. The ten correction events are
nested in five runs. Each trial starts a fresh desktop and Live session.
There is no whole-trial retry. The historical and current runs are separate
blocks with different runtime and worker versions. These are observed
configuration differences, not an isolated estimate of CUDA graph effects.

| Measure | Earlier | Decode graphs | Strict trial success, earlier → now |
| --- | ---: | ---: | ---: |
| [Browser to editor](cfast-gui.csv), closed Live delegation | 2485 / 2491 | 2484 / 2485 | 5/5 → 5/5 |
| First verified visible change | 6365 / 7478 | 2976 / 3801 | Same five |
| Correct file save | 9657 / 10835 | 3802 / 5718 | Same five |
| Finish after verification | 11095 / 14555 | 4149 / 6146 | Same five |
| [Two revisions](cfast-revise.csv), edited line read back | 5609 / 12599 | 2597 / 3181 | 5/5 → 5/5 |
| Next line read back after correction | 9555 / 16504 | 3657 / 4266 | Same five |
| [Resume](cfast-pause.csv), next line after resume command | 7318 / 10747 | 2859 / 2999 | 5/5 → 5/5 |

The earlier references are [joined-gui](joined-gui.csv), [original revisions](turns-original.csv)
and [recovery-enabled pause](turns-recover.csv), respectively. The original
pause arm had 0/5. The new pause arm had recovery enabled and used zero
retries. These silent GUI runs had no speech playback to stop. The local
speech fence took 40 / 41 ms from detected onset in both the pause and
revision blocks. The transfer handoff time barely moved. The large gain
was after delegation. X11 capture ran at 10 Hz, with one fresh image per
visual decision, not ten decisions per second.

## Cancellation

[Earlier](turns-original.csv) explicit cancellation passed 5/5. In the
[new untyped block](cfast-cancel.csv) all five files correctly retained
only the first line but the agent issued finish instead of cancel in all
five. Strict success fell to 0/5. Live used wording outside the local
stop grammar. Some delegations also claimed four lines were already written.
File verification used the actual document throughout.

The [typed follow-up](cfast-typed-stop.csv) reused Agent-Venus for ambiguous
delegations. It canceled in 3/5 (1799 / 1816 ms on those three). Trials 3
and 5 said to cancel remaining work, yet the classifier returned pause.
Both hit the 80 s cap. There were no post-cancel writes. These failures
motivated a separate classifier instruction to distinguish terminating
future work from temporarily waiting, independent of preserving past work.

The [scope-aware follow-up](cfast-scope-stop.csv) explicitly canceled in
5/5 with one line preserved, no later writes and 1789 / 1827 ms to terminal
cancel. Strict typed success is **4/5**. In trial 2 Live sent an explicit
cancel-current-task instruction. The existing local stop rule halted it
immediately, so there was no Venus intent ID. The original typed score
requires that ID. This result does not establish 5/5 classifier reliability.

[Route-only replay](cfast-probe.csv) isolates the changed instruction.
We fed 25 previously closed follow-up goals (21 unique strings) to the same
real Agent-Venus after the desktop blocks. All 5 cancellations, 5 pauses,
5 resumptions and 10 revision intents matched, including the two earlier
false pauses. P50 / P95 was 222 / 233 ms. This is an in-sample diagnostic,
with no Live audio, screenshots or Pi actions. It contributes zero desktop
trials. To repeat, pass JSONL to `scope-probe.cjs` in the isolated client
container. Use the closed handoffs after turn 1 in ascending trial and turn
order from typed-stop, recover and changes, in that order. Send only
`goal` and the actual boolean `paused` state. Match the UTF-8 goal hashes
before comparing results. Independent recordings remain necessary.

## Speech during playback

The [earlier split arm](turns-split.csv) finished 0/10 files. [Endpoint
feedback alone](cfast-feedback.csv) also finished 0/10. One acknowledgment
trial had an invalid decision and the other nine trials reached deadline.
Live produced five free-form interruption delegations. None matched the
fixed control label. The [routed follow-up](cfast-routed.csv) kept the
same stimuli, 250 ms trigger, initial state and strict overlap checks.

| Routed outcome | Backchannel | Silence and continue |
| --- | ---: | ---: |
| Correct final bytes | 2/5 | 4/5 |
| Correct control plus verified task completion | 2/5 | 2/5 |
| Playback actually active when fenced | 2/5 | 0/5 |
| Strict task and audio success | 1/5 | 0/5 |
| First audio packet, P50 / P95 ms | 896 / 1024 | 956 / 979 |
| Intent inference, ms | 238 / 330 (4) | 316 / 331 (5) |

- Acknowledgments 1 and 5 produced different requests and 2 produced no
  usable control. All three held until deadline. Trials 3 and 4 resumed
  writing after 2135 and 2584 ms. Only 4 demonstrated interrupted and
  restarted playback. The two measurable sink stops were 39 and 79 ms.
- Interruptions 1 and 2 correctly resumed after 2657 and 1889 ms. Trial 4
  had an incomplete delegation without the ordered values. It saved one
  line and incorrectly finished. Trials 3 and 5 finished correct files
  after an acknowledgment classification instead of mute. The strict
  judge flags all eight writes under those two wrong control decisions.
  These are intent errors, not stale-revision saves. No stale saves were seen.
- All five interruption waveforms started while a packet was playing.
  The sink ran dry within about 1 ms of injection, before speech detection
  19–40 ms later. There are **zero** qualifying mute stop latency samples.
  Counting naturally empty output as a successful stop would be misleading.
  The split task tests resumption of an outstanding goal, whereas revision
  and pause also test continuation after real edits.

Keep decode graphs as a lab option. Keep free-form overlap routing
experimental. Next measure playback buffer depth and verify sustained
overlap before drawing latency conclusions. A missing goal or uncertain
permission should prompt clarification before any further edit.

## Reproduction and cost

Use the staging and admission instructions in [SPLIT.md](SPLIT.md), the
pinned versions in [DEPLOYMENT.md](DEPLOYMENT.md), and the same recordings
and triggers as [TURNS.md](TURNS.md). Stage the current actor files only,
including `turn-tape.cjs`, `write-fence.cjs`, `write_fence.py`,
`split-turn.cjs` and `turn-policy.cjs`. Keep judges, transcripts and old traces
outside the actor. The new launcher checks module loading and requires a
start event. Before this check existed, nine setup attempts lacked the tape
module and ended before a session start or any PCM. These were archived
separately. Every trial with actual speech is included.

Set `FD_GRAPH=decode` on the Venus launcher and `LAB_SPLIT=yes` on the Live
launcher. Verify readiness, idle-device ownership and lease time between
blocks. Run sequentially with fresh output directories. A fresh allocation
may be necessary. Never reuse the same folder with an older split block.

```sh
bash joined-run.sh gui
for block in changes recover cancel feedback typed-stop routed scope-stop
do
  bash rows-run.sh "$block" || exit 1
done
```

Collect via `desk-report.py` and verify the JSONL digests. From the lab
source directory, use `node joined-score.cjs gui.jsonl` for the five
transfers. For the five-trial edit blocks use
`node rows-score.cjs FILE ARM` with original for changes and cancel,
recover for pause, typed-stop and scope-stop for the two follow-ups.
Use `node split-score.cjs ARM FILE` with feedback and routed, each with
both five-trial tasks. Keep failures and missing triggers. The setup uses
the implementation at `30489ea`. The final script includes the later
opt-in scope flag, a shell default-argument fix and stricter offline
evidence checks. Earlier conditions used the same decision paths without
the later opt-in code. No in-progress session changed code.


The eight blocks contain 50 real desktop attempts including failures.
The model services used three previously idle H100 devices for approximately
1.41 GPU-hours including startup and waits. One snapshot showed 78,671 MiB
on each Venus worker and 29,075 MiB on Live. These are device readings,
not peak measurements. Monetary cost is unknown. The server logged 177
chat completions requests. The desktop traces account for 152 Venus
responses (247,784 total reported tokens), and the separate routing replay
accounts for 25 (8,363 tokens). These totals exclude Live audio inference.
Both containers ran offline with a private Unix socket. There were zero
observed M4, Bison, GLiDE or GUI-Owl requests. Both verified containers
were stopped and the three devices were checked free after the run.
