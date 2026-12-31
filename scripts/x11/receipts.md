# Explicit tool receipts on 51278

[Implementation](https://github.com/flagos-ai/FlagDive/commit/4fe0e71) · [Server patches](../../deploy/sglang-omni/README.md) · [Paired measurements](receipts.csv) · [Earlier 51278 run](serial.md) · [51276 experiment](native76.md)

## Protocol and controls

The existing 51278 FC server queued tool outputs in the thinker's input slots without emitting explicit completion events. The update identifies each result by call ID when accepted and again when the processing unit finishes. Several results can share a unit. A refusal can be consumed successfully. No action is dispatched from a transcript, a receipt or a reminder.

Only an idle session with a consumed receipt and a current authorized frame can receive the fixed decision reminder. At most one reminder can be sent per session. There is no new model or retry of a previously submitted command. Both prompt fields, FC sampling configuration, checkpoint, two GPUs, Pi runtime, tools and recorded clock are unchanged. The live deployment's sampler file matched its previous version byte for byte. The checkpoint comparison passed 6,968 state transitions. A separate fixed-image tool challenge returned the correct random code after lookup and confirmed both tool outputs. That challenge is excluded from the desktop score.

The benchmark compares the earlier aligned arm to one new run on the same ten fixtures. The codes, city order and audio files were checked for equality. The file path in the editor title changes each time. All trials used fresh isolated Linux desktops or windows, Chromium, Mousepad for copy, real X11 screen video over H.264/WebRTC, Mandarin WAV input, 10 Hz video and a 500 ms prefix. No AX, DOM, OCR, transcript hint, task script, extra model, microphone or manual correction. The final screen or saved file was graded outside the controller after revocation. The two runs are sequential and small. Changes in outcome cannot be attributed to the receipt mechanism alone.

## Reading the rows

- `exact` measures final pixels or disk contents. `verified` additionally requires clean transport and matching observed physical actions. `done` also requires the model to have requested verification.
- `local_results`, `added` and `applied` count client submissions, session acceptance and completed consumption respectively. `ack_ms` lists the elapsed time from submission to consumption in result arrival order. A blank field means unavailable.
- `next_after_result` and `next_after_ack` count further non-finish calls following the first local result and the first explicit completion respectively. It is possible for the next call to be generated before the first receipt. A later timestamp alone cannot establish that the receipt caused the call.
- `posts_after_result` counts physical inputs delivered after the first local result, including queued actions. `first_post_ms` and `save_ms` start at the end of the recording. A save timestamp measures shortcut dispatch. The judge checks final bytes separately.

## Copy and save

All five new attempts posted click, type and save, requested verification and passed it. The prior run had four exact files, three clean verified outcomes and two with an explicit finish. Among the prior failures, copy63 had a transport error after the correct save. The new run used no reminder on any copy trial.

| Copy measure | Previous | Receipts |
|---|---:|---:|
| Trials with a non-finish call after first local result | 5/5 | 5/5 |
| Trials with physical input after first local result | 4/5 | 5/5 |
| Median first local result to next non-finish proposal | 422 ms | 386 ms |
| Median speech end to first physical input | 2.278 s | 2.268 s |
| Median speech end to save shortcut on exact files | 3.451 s | 3.362 s |

The median save time includes four previous and five new attempts. The three proposals for click, type and save can overlap in time with the receipts. In copy63 all three physical actions had already been posted before the first completion reached the controller. The first two results were consumed in the same unit. A client-side barrier waiting for each completed unit would change the timing of this sequence.

## All matched trials

| Measure | Previous 51278 | Patched 51278 |
|---|---:|---:|
| Exact file or final selection | 4/10 | 5/10 |
| Verified with clean close | 3/10 | 5/10 |
| Model finish and verification passed | 2/10 | 5/10 |
| Correct selection | 0/5 | 0/5 |
| Trials with non-finish proposal after first local result | 6/10 | 7/10 |
| Trials with physical input after first local result | 5/10 | 7/10 |
| Explicitly completed results | 0/33 | 36/36 |
| Invalid function calls / transcript markup | 0 / 0 | 0 / 0 |
| Accepted slots | 2,050/2,052 | 2,310/2,310 |
| Decoded FPS | 10.002 | 9.988 |
| M4 / additional planner calls | 0 / 0 | 0 / 0 |

The update added only the receipt flag to the negotiated capabilities under the same configuration. All 36 results had an acceptance and a matching completion event. Median time from local submission to completion was 939.5 ms (maximum 1,416 ms). Four sessions included another non-finish call after the first explicit completion. Some other sessions had already submitted their last action by then. Eight video slots used the latest held frame. No slots were masked. All ten new attempts ran without a reconnect.

Three selection trials triggered a reminder. Pick62 and pick66 produced another click 4.248 and 7.302 seconds later. Each changed the horizontal coordinate by just two normalized units and left the vertical coordinate unchanged. Pick64 stalled without another proposal. Pick63 and pick65 requested verification on a visibly changed but incorrect row. The independent judge failed all five. A subsequent action can therefore be measured separately from recovery of the task. Next isolate full-screen coordinate grounding, observe whether a click actually changed the target and guard against repeated misses.
