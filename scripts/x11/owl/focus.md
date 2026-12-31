# Continuing after a verified focus change

Phase 1, issues #6 and #8. [Receiver setup](../README.md) · [Prior comparison](engines.md) · [Current per-trial data](focus-trials.csv) · [Event traces](focus-events.csv)

## Change under test

In v2, a refusal could use the only post-receipt reminder. After a successful corrective click there was no remaining way to ask for a fresh decision. In the previous SGLang copy64 and copy65 sessions the server acknowledged the focus change and no more native actions arrived for over 13 seconds.

[b86e35c](https://github.com/flagos-ai/FlagDive/commit/b86e35c) reserves one independent request for focus progress. The local controller requires a posted click or app switch, a settled change of foreground, the latest matching consumed tool result, an idle executor, a fresh aligned view and an unchanged generation and view revision. Eligibility begins after two completed media units and expires after seven. Unit ticks need not align with the instant of acknowledgment. The ordinary reminder still requires three ticks. New proposals supersede old receipts. Each marker is single-use on both sides. The v3 receiver accepts no marker payload and injects a fixed instruction to reassess the current task. It supplies no action arguments. Only the next native model call may enter Pi.

Replaying the two archived event histories through the receipt watcher made the additional focus request eligible in both. This checks the controller only. All scores below use fresh live sessions.

## Design and scoring

Both engines used the same GUI-Owl 4B checkpoint for single-image point localization. MiniCPM-o 5.5 alone chose actions using 1000 ms units and 10 Hz real X11 video. Each pair reused only the previous randomized material and prerecorded Mandarin command, with fresh Chromium and Mousepad windows, alternating worker order. Matched checks included WAV hashes, browser pixels, an unobstructed editor, a fresh display grant and per-run M4 counters. No transcript, AX, OCR, DOM, M4, separate decision model, manual completion or audio replay. Each run was graded once after input revocation.

- Exact checks final selected pixels or saved bytes. Verified also requires posted, observed actions and a clean stream. Verified + finish additionally requires the model to request verification. A stalled session with correct material may pass verified but cannot pass verified + finish.
- The v2 rows are the prior run on the same materials. They were not interleaved with v3. Comparing builds cannot separate the change from run-to-run variation in model proposals. These two task types with five materials each are not a general GUI benchmark.
- Times are medians in milliseconds from speech end. Submit is the first submission that led to posted input. Observation is the corresponding settled view. Selection and save measure the successful click or Ctrl+S post on a correct outcome. Save uses verified transfers only. Session end includes stalled and failed sessions.
- In the transfer table, a negative interval from acknowledgment to edit proposal means the model issued the ultimately posted edit before the server consumed the focus receipt. Such a sequence tests serialization, not post-acknowledgment reasoning. A dash means no corresponding event. In the traces, call IDs are local ordinals. Time zero marks speech end.

| Worker | Receiver | First hit | Selection | Saved transfer | Exact | Verified | Verified + finish |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | v2 | 10/10 | 5/5 | 5/5 | 10/10 | 10/10 | 10/10 |
| Transformers | v3 | 10/10 | 5/5 | 4/5 | 9/10 | 9/10 | 9/10 |
| SGLang | v2 | 10/10 | 5/5 | 2/5 | 7/10 | 7/10 | 7/10 |
| SGLang | v3 | 9/10 | 5/5 | 3/5 | 9/10 | 8/10 | 7/10 |

| Worker | Receiver | Submit | Observation | Selection | Save | End |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | v2 | 2576.5 | 3338 | 2584 | 4008 | 8601.5 |
| Transformers | v3 | 2570.5 | 3327 | 2600 | 3981 | 9549 |
| SGLang | v2 | 1838 | 2595 | 1823 | 3362 | 8184 |
| SGLang | v3 | 1792 | 2569 | 1777 | 7176 | 8451 |

| Worker | Case | Ack to focus prompt | Next call | Prompt to next call | Ack to posted edit proposal | Verified | Stop |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | copy62 | – | – | – | -1808 | 1 | verify |
| Transformers | copy63 | – | – | – | -1778 | 1 | verify |
| Transformers | copy64 | 1615 | type | 1550 | 3165 | 1 | verify |
| Transformers | copy65 | – | – | – | – | 0 | stalled |
| Transformers | copy66 | – | – | – | -1803 | 1 | verify |
| SGLang | copy62 | 1606 | type | 1379 | 2985 | 1 | stalled |
| SGLang | copy63 | – | – | – | -1738 | 0 | verify |
| SGLang | copy64 | 1615 | type | 1551 | 3166 | 1 | verify |
| SGLang | copy65 | – | – | – | – | 0 | error |
| SGLang | copy66 | – | – | – | -928 | 1 | verify |

All 20 v3 runs count, with no replacements. Both arms had zero M4 and planner requests. Transformers decoded 9.995 FPS, accepted 2140/2140 frames and consumed 39/39 receipts. SGLang decoded 9.996 FPS, accepted 1965/1970 frames and consumed 30/30 receipts. The first-hit denominator includes all runs. The SGLang arm posted no click in one run, so its submission and observation medians cover nine trials. All nine posted first clicks hit. The first submission was earlier with SGLang on all nine matched pairs with input, a median paired difference of 767 ms.

There were three focus requests. All three were followed by fresh edit proposals and correct saved bytes, with two verified finish requests. Median time from focus receipt to request was 1615 ms and from request to edit proposal 1550 ms. No transfer posted more than one edit. The three failures and all recoveries are retained below.

## Where recovery helped

- In both copy64 sessions, an initial edit was refused before focus and the subsequent save lacked a preceding edit. The ordinary reminder prompted an editor click. The gateway acknowledged this click, then the focus reminder fired after 1615 ms. MiniCPM-o issued a new edit 1550 ms later with Transformers and 1551 ms later with SGLang. Both transferred the correct code, saved and requested verification. Time to save was still over 16 seconds in both.
- SGLang copy62 also produced a new edit after the focus prompt. The file was correct, but the session stalled without a finish request. This is independent task success without autonomous closure.

## Remaining failures

- SGLang copy63 saved the correct bytes and requested verification. A further native call arrived during drain. The client rejected it without execution and marked the stream as failed.
- SGLang copy65 stopped before any input was posted. The capture log continued while five frame slots lacked confirmation. The RTC pacing guard closed the session. This run had no successful focus receipt.
- Transformers copy65 changed focus via app switching and proposed another action before a focus prompt was due. An additional click had no confirmed local effect. Dependent operations were retired, a near miss was refused and no edit was posted. The one ordinary reminder did not lead to a successful transfer.

## Decision

Keep Transformers as the default 4B profile. The paired cross-application sample is too small to rank engines. In this run both saved copy64 after the ordinary reminder was exhausted. Recovery still takes multiple seconds. Next isolate the pre-focus refusals, the no-effect click after switching and the late call during drain. Keep discarding stale writes and report closure separately from disk correctness.
