# FlagDive · Live speech delegation

An opt-in experiment on branch `experiment/llada-live-duplex`, baseline
`df8f3174ddedbc3ea219cc5ed108939fe1c2af11`. [Offline results](RESULTS.md)
separate deterministic controls from missing real-model evidence.
No service, GUI, speaker or microphone is opened on import.

[Closed FC payload audit](FC-AUDIT.md) and [hybrid transfer trials](HYBRID.md)
use isolated services and the same Pi runtime.

## Question and comparison

Can an assistant recognize acknowledgements, stop speaking while continuing
work, handle two corrections without losing progress, and confirm completion
only after independently reading the result?

| Group | Speech | Visual decision and proposed actions | Condition |
| --- | --- | --- | --- |
| A | MiniCPM-o 5.5 | MiniCPM-o 5.5 | Frozen baseline above |
| B | Same model and build | Same model and permissions | Change only admission and async delegation |
| C | LLaDA3.0-Live | Agent-Venus-35BA3B | Preserve original example and report paired adaptation separately |
| D | LLaDA3.0-Live | MiniCPM-o 5.5 | [Independent Live + MiniCPM-o trials](HYBRID.md) |
| E | Realtime-Venus-Omni-1.5 | Native synchronized video and optional external planner | Separate pa and omni probes, no desktop dispatch |

See [active voice controls and same-day desktop trials](PLAYBACK.md)
for the latest C-X evidence.
See [calendar sensitivity, control expiry and paused routing](CONTROL.md)
for the paused-task study.
See [incomplete voice controls](REREAD.md) and the [C-X endpoint branch
and fresh authorization experiment](BRANCH.md) for the baseline.
See [paired Venus cache trials and unseen controls](CACHE.md) for the preceding study.
See [resuming a verified prefix](PREFIX.md) for the preceding baseline.
See [short interruption recovery](BRIEF.md) for the pre-dispatch study.
See [control timing and short interruptions](DRAIN.md) for the earlier paired edit runs.
See [dictation fidelity and position tracking](LITERAL.md) for the indexed list experiments.
See [revising an active task during speech](DUET.md) for the original overlap and amendment study.
See [speech onset and matched routing](PHASE.md) for the alignment study.
See [Live delegation fidelity and event-driven editing](LANE.md) for the previous desktop trials.
See [buffered playout and stop controls](OVERLAP.md) for their playback baseline.
See [C-X latency and interrupted work](CFAST.md) for the earlier runs. Use isolated reserved GPUs, an independent endpoint and
a disposable desktop. Reuse existing images and weights read-only when
possible. Keep GUI-Owl localization, AX, vision-only and different service
patches in separate cohorts. Keep M4, Bison and GLiDE off. No cloud fallback.

See [the multi-turn MiniCPM-o study](MULTITURN.md) for the receipt and authorization experiments.
See [the split speech experiment](SPLIT.md) for live overlap failures and the isolated control diagnostic.
See [the real multi-turn trials](TURNS.md) for two corrections, cancellation, pause and interrupted speech.
See [the joined C-X experiment](JOINED.md) for real Live-to-Venus transfer trials.
See [the paired X11 trial](DESKTOP.md) for the first cross-application
measurements and the separate instruction sensitivity study.

See [Realtime-Venus](REALTIME.md) for the isolated 500 ms path. The
`ask_backend` request is a planning candidate. FlagDive must independently
authorize, execute through Pi and verify effects before confirming them.

## Sources and implementation

Upstream [example at 4b77a08](https://github.com/inclusionAI/LLaDA3.0-Live/tree/4b77a081c4961773ef9ccb68ee59fcdae41bf46e/examples/agent_venus),
[Live model card](https://huggingface.co/inclusionAI/LLaDA3.0-Live/blob/b084919936022d849b9405ed1f2bdbe54efb313f/README.md),
[Venus model card](https://huggingface.co/inclusionAI/Agent-Venus-35BA3B/blob/f9604f120965577fa23fd3197cc1bd4ceaa011bd/README.md)
and [GUI contract](https://github.com/inclusionAI/Agent-Venus/tree/d7ea1fa7e4b6bb62796eea1857d590e5d517fa60/codebook/osworld-verified)
identify reviewed references. See the [isolated deployment](DEPLOYMENT.md) and [transport evidence](PROBES.md) for the separate GPU experiments.

- [Bridge](https://github.com/inclusionAI/LLaDA3.0-Live/blob/4b77a081c4961773ef9ccb68ee59fcdae41bf46e/examples/agent_venus/bridge.py#L19-L53).
  [LiveWire](wire.cjs) keeps a sequence watermark even for non-task chunks,
  preserves a whole decision and accepts only closed delegations. Assistant
  backchannel state does not classify user intent. Raw text, previews and
  transcripts cannot execute an action.
- [Audio](https://github.com/inclusionAI/LLaDA3.0-Live/blob/4b77a081c4961773ef9ccb68ee59fcdae41bf46e/examples/agent_venus/live_audio.py#L14-L35).
  Web requires preview acknowledgement. Convert 400 ms of 16 kHz mono PCM16
  to float32. Fence 24 kHz output by epoch in slices of at most 20 ms.
  Call `played(part)` only after a physical write. An audio cancellation
  leaves task identity intact.
- [Desktop](https://github.com/inclusionAI/LLaDA3.0-Live/blob/4b77a081c4961773ef9ccb68ee59fcdae41bf46e/examples/agent_venus/desktop.py#L80-L196).
  The external agent sees the desktop. [connect](stream.cjs) starts a
  planner off the media path. A new delegation retires a pending decision
  even for identical goals. The host supplies the planner, transport and
  playback sink, and calls `close()` on teardown.
- [Duplex](duplex.cjs) accepts an authorized structured plan of registered
  Pi tools. Dispatch with a captured `nextBinding(task.view())`. Reuse
  TaskState, Generations and Receipts. Each driver calls `ctx.check()`
  immediately before submission and implements independent verification,
  reconciliation and a final readback. A correction inserts a new operation
  before the unaffected suffix or replaces a pending range. Never replay an
  ambiguous result. `playback.confirm` is a host hook after verification.
  No completion message is invented for the official protocol.
- [Admission](admission.cjs) consumes ordered 20 ms frames via SpeechGate.
  The held policy freezes new submissions while awaiting a structured intent
  for that speech token. Acknowledgements, questions and silence-only
  requests preserve progress. Pause and cancel retire old actions.
  Semantic classification and real device drivers remain external.

## Offline reproduction

Run in the isolated worktree on macOS with Node 22.19+ and the local Tingting voice.

```sh
npm ci --ignore-scripts --no-audit --no-fund --cache .build/llada-npm
node --test tests/task-state.test.cjs FlagDive/pi/runtime.test.mjs benchmarks/llada-live/*.test.cjs
node benchmarks/llada-live/fixtures.cjs --render
node --permission --allow-fs-read="$PWD" --allow-fs-write="$PWD/experiments/llada-live" \
  benchmarks/llada-live/replay.cjs > .build/llada-trials.json
node --permission --allow-fs-read="$PWD" --allow-fs-write="$PWD/experiments/llada-live" \
  benchmarks/llada-live/replay.cjs --csv > .build/llada-trials.csv
cmp .build/llada-trials.csv benchmarks/llada-live/trials.csv
```

The renderer verifies existing WAVs and refuses conflicting data. Voice
versions may change digests and onset timing. Files stay in the ignored
lab directory. The renderer does not play audio. The replay rejects and
counts outgoing Node TCP, UDP and fetch attempts before loading Pi.

## Real-model protocol

Use five independent material variants per task, alternate A/B order and
start each from a fresh state. Keep failed attempts and retries. Provide
only the current audio after the trigger, never the generated transcript,
later prompts, source values or judge. Show transfer data only in a browser
and verify the output in a separate editor. Trigger corrections on the
first distinct verified rows one and three. Start the overlapping turns
250 ms into actual assistant speech and resume 1,200 ms after pause.
Report missed triggers in the denominator, including atomic edits and absent
assistant speech.

Upstream's [stock WAV path](https://github.com/inclusionAI/LLaDA3.0-Live/blob/4b77a081c4961773ef9ccb68ee59fcdae41bf46e/examples/agent_venus/desktop.py#L219-L260)
runs a muted button trial. Its [GUI preset](https://huggingface.co/inclusionAI/LLaDA3.0-Live/blob/b084919936022d849b9405ed1f2bdbe54efb313f/thinker/config.json#L45-L49)
can delegate silently. Pin the active prompt and report C-adapted separately.
Use a conversational condition for actual speech overlap.

Timestamp first audible output and first visible effect from input onset,
physical stop from interruption onset, correction readback and first resumed
original step from revision speech end. Report sample counts, median and
nearest-rank P95. Preserve first and eventual success, false interruption,
admission holds, stale writes, duplicate effects, service counters, peak GPU
memory, request cost and all material configuration differences.

## Optional local hold

A host with an independent semantic admission path can bind the live
stream's `holdAudio` and `releaseAudio` methods to `admission` in held mode.
Supply the same synchronous control sender as `sendControl` on `connect`
and `playout.send` on `admission`. Keep the default path when that classifier
is unavailable. The server alone cannot reliably distinguish acknowledgements
from a request to stop speaking.

On local VAD the host withholds new 20 ms output slices. The in-flight
slice can finish. On an acknowledgement the queued audio can resume, unless
the server already cancelled it. On an explicit silence decision, the host
drops buffered output and sends an interrupt for any later speech epoch.
No playback acknowledgement is synthesized for dropped samples. Muting is
task-scoped. A bound, classified revision, append or resume reopens plan
delegation after a protected turn. The host must resolve every hold or cancel
on timeout. A hard stop remains valid even during a hold. A controller with
no verified semantic source must not guess the intent from a transcript.
