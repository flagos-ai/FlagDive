# Execution stability with the 4B point locator

[Trial data](stability-trials.csv) · [Event sequences](stability-events.csv) · [Earlier focus comparison](focus.md) · [Operator setup](../README.md)

## What changed

The current run uses [80ad1b6](https://github.com/flagos-ai/FlagDive/commit/80ad1b6) for both workers. Only the 4B point inference engine varies between the two current arms. The earlier run used b86e35c with the same v3 receiver. The two builds ran at different times. Neither a faster locator nor a change in aggregate score alone proves causality.

- The disposable X11 seat can confirm retained keyboard focus when clicking the same granted window immediately after a switch, even if the local pixel patch did not change. The executor requires a separately proposed edit and rechecks keyboard ownership. A miss, obstruction or stale generation still retires dependent inputs.
- On the Omni path, five outstanding frame confirmations suspend the executor. Capture and audio continue with a bounded queue. Old confirmations cannot authorize input. A recent frame with low outstanding depth is required to resume.
- Save feedback asks for an explicit verification request. Only one redundant empty finish with a fresh ID can be retired after consumption of an earlier finish during teardown. No extra tool execution or fabricated receipt is allowed. Final grading is unchanged.

## Primary comparison

MiniCPM-o 5.5 received live X11 video and prerecorded Mandarin without a transcript. It alone proposed actions via Pi. The gateway used ten frames per 1000 ms unit. A validated click target could request one full-resolution image for GUI-Owl 4B. No AX, DOM, OCR, application-specific controller, second decision model, M4 or manual completion. Isolated fixture checks covered original audio hashes, matching material, initial browser pixels and a clean editor. Both engines used fresh windows in alternating order for five row selections and five transfers to Mousepad. The judge ran after revocation. The earlier scores below come from the previous batch. No replacement runs are included.

Exact means the selected pixels or saved bytes matched. Verified also requires observed input and a clean stream. Verified + finish additionally requires a model request to verify. First hit uses all trials as the denominator, including no-click trials. Times are medians in milliseconds from speech end. Submit and observation use runs with posted input. Save uses the Ctrl+S submission on verified transfers only and excludes judging time. End includes failures. Negative receipt-to-edit intervals indicate an edit proposal issued before the server consumed the focus receipt. They are evidence of queued actions, not response-dependent reasoning. Dashes mark missing events.

| Worker | Build | First hit | Selection | Saved transfer | Exact | Verified | Verified + finish |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | Before | 10/10 | 5/5 | 4/5 | 9/10 | 9/10 | 9/10 |
| Transformers | Current | 7/10 | 5/5 | 2/5 | 7/10 | 7/10 | 6/10 |
| SGLang | Before | 9/10 | 5/5 | 3/5 | 9/10 | 8/10 | 7/10 |
| SGLang | Current | 10/10 | 5/5 | 5/5 | 10/10 | 10/10 | 9/10 |

| Worker | Build | Submit | Observation | Selection | Save | End |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | Before | 2570.5 | 3327 | 2600 | 3981 | 9549 |
| Transformers | Current | 2633 | 3461 | 2732 | 14657 | 7276 |
| SGLang | Before | 1792 | 2569 | 1777 | 7176 | 8451 |
| SGLang | Current | 1780.5 | 2510.5 | 1706 | 3314 | 6181 |

| Worker | Case | Ack to focus prompt | Next call | Prompt to next call | Ack to posted edit proposal | Verified | Stop |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | copy62 | – | – | – | – | 0 | rejections |
| Transformers | copy63 | – | – | – | – | 0 | rejections |
| Transformers | copy64 | – | – | – | -1671 | 1 | verify |
| Transformers | copy65 | – | – | – | 19047 | 1 | stalled |
| Transformers | copy66 | – | – | – | – | 0 | error |
| SGLang | copy62 | 1640 | type | 1417 | 3057 | 1 | verify |
| SGLang | copy63 | – | – | – | -961 | 1 | verify |
| SGLang | copy64 | – | – | – | -952 | 1 | verify |
| SGLang | copy65 | – | – | – | -939 | 1 | verify |
| SGLang | copy66 | – | – | – | -928 | 1 | verify |

| Worker | Decoded FPS | Frames accepted | Receipts consumed | Click hits / posted | Locator P50 (ms) | Refusals | Focus markers | Focus-only clicks | RTC holds | Late finishes retired |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | 9.979 | 2024/2035 | 31/31 | 7/7 | 1453.5 | 12 | 0 | 0 | 1 | 0 |
| SGLang | 9.967 | 1830/1830 | 32/32 | 10/10 | 670 | 3 | 1 | 0 | 0 | 0 |

## Reading the results

SGLang verified 10/10 vs 8/10 in the earlier batch. Nine finished explicitly. In pick64 it selected the right row, recited the click receipt in the speech channel, then announced completion without a native finish. Four of five successful transfers reached save in 3.19–3.37 seconds. After a refused initial click, copy62 took 14.372 seconds. Its ordinary and focus reminders led to a new edit proposal and a verified save. Median save across the three transfers verified in both SGLang batches fell from 7176 to 3370 ms.

Transformers verified 7/10 vs 9/10 previously. Copy62 and copy63 stopped after pre-post denials. The old guest denial code does not identify the exact guard. Copy65 saved after a masked transition and a fresh proposal but did not finish. Copy66 reached the outstanding-slot limit and failed before any desktop action. Three transient X11 BadWindow diagnostics occurred during startup (Transformers copy62 and copy66, SGLang pick66). The existing window search loop proceeded to a valid desktop and full speech in each case. All scored attempts remain in the table.

SGLang reached first submission earlier across the seven pairs with posted input in both arms. Median paired advantage was 917 ms. Its median first action was nearly unchanged against the preceding SGLang batch. Both builds verified 17/20 in aggregate. Sample size and differing trajectories preclude a reliability ranking or attributing the increase to individual fixes. There was no natural focus-only click or redundant terminal finish in the current twenty trials. Neither feature can be credited for those successes. No change to the default worker.

## Separate diagnostics excluded from the scores

1. In a new SGLang pick64 session, the client held six inbound slot notifications during speech for 601 ms. The transport entered backpressure at five outstanding slots, retired five notifications and resumed on a recent frame. No desktop proposal was submitted during the hold. All 260 frames were accepted. Selection was exact, but the model did not request verification. This tests bounded return-path jitter, not an outage or loss of video at the model.
2. On a new disposable fixture, an operator probe switched to the empty editor, confirmed X11 keyboard ownership and clicked its blank area twice. Both events reported retained focus. No text or save was issued. An offline integration test covers the queued edit and the second focus check.
3. Ten independent pre-post checks with injected delays of 0–240 ms reached the guest with a valid display grant. XTEST execution was suppressed. Eight passed and two exceeded the 500 ms freshness limit at final validation (519 and 511 ms). This demonstrates a possible failure mode without identifying the original denials. Keep the freshness bound. A useful follow-up is to reduce guest process startup and record separate denial reasons.
4. Offline tests exercise retirement of a single empty finish after an acknowledged terminal receipt, plus rejection of mutated, malformed, duplicate and repeated late calls. No response is replayed.

## Follow-up on spoken receipts

[Selection trials](stability-closure.csv) pair the original ten selections above with ten separate reruns of the same audio and initial pixels. In primary SGLang pick64 the model spoke the instruction in its click feedback, reported completion aloud and never issued finish. The compact variant preserves the posted status, point and local change flag, removing the prose instruction after a local change. The first pair (pick64) ran with that field deleted by the experiment wrapper. The remaining eight sessions used the equivalent implementation in ee7baee. No cross-application sessions were repeated for this change.

| Worker | Receipt | Verified | Verified + finish | Click echo | Speech guard echo | End (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Transformers | Primary | 5/5 | 5/5 | 0/5 | 1/5 | 7242 |
| Transformers | Compact | 5/5 | 5/5 | 0/5 | 1/5 | 10380 |
| SGLang | Primary | 5/5 | 4/5 | 1/5 | 0/5 | 7166 |
| SGLang | Compact | 5/5 | 5/5 | 0/5 | 3/5 | 11163 |

Echo counts are phrase matches in the output transcript for the beginnings of the local-change instruction and the earlier speaking refusal, respectively. They do not measure all spoken feedback. End is median milliseconds after speech. All ten compact runs explicitly requested verification. Session time increased in both arms. Three of five compact SGLang runs echoed the early refusal, which happens before a local click receipt can have any effect. The data support treating early speech timing separately. Do not combine these ten runs with the primary comparison.
