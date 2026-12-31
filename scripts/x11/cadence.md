# Native cadence at constant video rate

Phase 1, issues #6 and #8. This is a clock experiment on one deployment, with the normal service left unchanged. [Desktop records](cadence.csv) · [random-code probes](cadence-probe.csv) · [experimental setup](../../deploy/sglang-omni/README.md#isolated-native-unit-experiment) · [separate locator comparison](owl/README.md#paired-10-hz-desktop-results).

## Correction after inspecting initial screenshots

The saved initial images for copy66 at 200 ms and all five 100 ms transfers show the same Mousepad recovery dialog in place of the blank editor. These six attempts remain in the original CSV and the raw totals below. They cannot measure transfer accuracy on the intended starting state. Excluding them leaves 1/4 transfers at 200 ms and **no valid 100 ms transfers**. The selection trials, independent nonce probes and earlier locator comparisons are unaffected. The fixture now isolates editor autosave data and checks the document title and geometry before granting input.

## Design

- Control at 1000 ms. Separate instance for 500, 200 and 100 ms in order. Same local MiniCPM-o 5.5 weights, FlagScale image, SGLang-Omni revision, FC sampling constraints, receipt protocol and TP2 configuration. Two H100s per service on one host. Each worker has a fixed input clock for its lifetime. Audio stays 16 kHz with 20 ms packets. At 10 FPS the frame stack changes from 10 to 5, 2 and 1. This also changes image packing, the relative amount of audio per unit and the number of opportunities for generation per second. The checkpoint is unchanged.
- Ten paired real desktop trials per arm, five Chromium row selections and five Chromium → Mousepad transfers with a save. Same randomized material per pair, fresh windows, same Mandarin recordings and padding. The earlier C arm at a24d575 is the shared 1000 ms control. The short arms use 4265d38. The direct control probes are fresh. No M4 counter increments, additional planner, GUI-Owl, OCR, semantic tree, transcript, model reconnect, repeated task audio or operator action inside a trial. No synthetic neutral video in the desktop runs.
- The trial controller grants an isolated X11 display. Pi posts native proposals only after the user audio ends. Inputs before that receive a refusal. The independent judge checks the final pixels or exact persisted bytes after revocation. Verified also requires the relevant observed actions, no runtime errors and a complete stream. A finish request is insufficient.
- For a separate receipt test, each arm gets five new 21 s sessions at 10 FPS using the same static browser image and recording. Explicit instructions define the sequence. The harness draws a fresh four-digit value only after get_code. Correct means exactly get_code then submit_code with that value. This does not require discovering the task from speech. No OS action is dispatched.

## Receipt probe

| Unit (ms) | Correct | Units/s | First call (s) | Calls apart (s) | Receipt to submit (s) | Tail lag (s) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1000 | 5/5 | 0.98 | 10.55 | 5.03 | 4.110 | 0.39 |
| 500 | 5/5 | 1.98 | 9.92 | 1.52 | 1.069 | 0.22 |
| 200 | 5/5 | 4.96 | 9.36 | 1.32 | 0.675 | 0.15 |
| 100 | 5/5 | 8.34 | 4.76 | 0.85 | 0.277 | 4.14 |

Medians across five runs. Units/s includes startup and drain. The first call is measured from media start. Tail lag compares the last media unit completion to the end of 21 s of input. Every session accepted 210 images and 1050 audio packets. The 100 ms worker answered during the recording and accumulated a queue. A native listen/speak event can be silent and contain no tool proposal.

## Desktop results

| Unit (ms) | FPS | Units/s | Action responses/s | Inputs/s | First submit (s) | Selected | Saved | Verified |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1000 | 10.001 | 1.00 | 0.129 | 0.135 | 2.103 | 0/5 | 4/5 | 4/10 |
| 500 | 9.997 | 2.00 | 0.088 | 0.111 | 3.909 | 1/5 | 1/5 | 2/10 |
| 200 | 9.987 | 5.01 | 0.049 | 0.049 | 5.607 | 0/5 | 1/5 | 1/10 |
| 100 | 9.999 | 7.20 | 0.325 | 0.162 | 1.389 | 0/5 | 0/5 | 0/10 |

FPS uses decoded frame deltas and receiver time. Units/s uses pooled intervals between completed units, excluding startup and any unfinished tail. Action responses count distinct response IDs containing non-finish proposals after speech end, including rejected calls. Inputs count posted actions. Both rates use total time from speech end through termination, including failures. Multiple calls can share a response. Neither rate implies that a new observation informed the action. First submit is conditional on posting, so failures without input do not pull it upward. Identical trial names in the [locator records](owl/trials.csv) refer to the same control runs.

| Unit (ms) | Submitted images accepted | Consumed results | Receipt P50 (ms) | During-speech refusals | No posted input | Cleanly verified / exact final state |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1000 | 2490/2490 | 44/44 | 976 | 0 | 0/10 | 4/4 |
| 500 | 2740/2740 | 47/47 | 528 | 8 | 4/10 | 2/2 |
| 200 | 2360/2360 | 45/45 | 441 | 28 | 7/10 | 1/1 |
| 100 | 2223/2250 | 115/130 | 508 | 26 | 2/10 | 0/1 |

Receipt time is from local result to server confirmation of consumption. Refusals also produce results. At 200 ms all ten trials proposed something during speech. Seven had a final speaking refusal followed by a cancellation, no reminder, and no post-speech proposal. The trace for pick62 shows click 1692 ms and finish 604 ms before speech end, both denied. The last refusal was consumed 245 ms before speech end. The response cancellation followed 224 ms before speech end. A controlled replay of the existing ReceiptWatch with a fixed valid frame permits a reminder after four seconds if the generation stays unchanged. Incrementing the generation suppresses it. The controller invalidates the generation on response cancellation. This identifies a recovery gap without establishing that a reminder would solve the task.

At 100 ms the median last observed unit lag was 6.286 s on the desktop. Nine trials rejected a late tool call while draining, including the one with the right final selection. One frame was masked. The first submit looks faster while 11 of 22 posted inputs were window switches. One trial switched six times. No transfer passed. The real desktop rate and lag differ from the static probe because media, generation and end conditions differ.

Keep the one-second control. A next experiment should preserve invalidation of all old actions and independently recheck the active user goal at speech end. Only a fresh decision against the current authorized frame should be able to act. The four arms are small, ordered samples and include different frame packing. No combined short-unit plus locator profile was scored.
