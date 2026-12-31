# Recovering from delayed frame confirmations and refused inputs

[Normal sessions](recovery-trials.csv) · [Previous and new outcomes](recovery-audit.csv) · [Fault probes](recovery-probes.csv) · [Event order](recovery-events.csv) · [Earlier closure study](closure.md)

## Method

The [new client](https://github.com/flagos-ai/FlagDive/commit/ffc065a) and v4 receiver use the same Pi dispatch path, MiniCPM-o 5.5 service and GUI-Owl 4B locator workers as the [previous client](https://github.com/flagos-ai/FlagDive/commit/366e9bd) with v3. MiniCPM-o proposes every action. A locator gets one scoped snapshot per click and returns a point. Neither an additional decision model nor M4 is enabled. There is no OCR, AX, DOM, task transcript or prerecorded action sequence.

The two current locator engines alternate on five selections and five transfers each. The earlier SGLang cohort uses the same materials from the preceding study, recorded at a different time. Each session starts with fresh granted windows in an isolated X11 desktop. One prerecorded Mandarin instruction is sent with ten real video slots per 1000 ms media unit. The fixture reuses the randomized materials, never past decisions. The operator checks audio hashes, initial pixels, clean editors and per-session counters. After revocation the judge checks the selected row or saved file. An exact result also needs observed input and a clean stream for verification. `Verified + finish` requires a model-requested finish as well. No failed run is replaced.

### Recovery behavior

- Five outstanding confirmations stop authorization and retire dependent proposals. Only a new, non-repeated, unmasked image with age and return time below 300 ms and at most one outstanding slot can restore input. Old confirmations are telemetry only. An input already submitted can be read back on the fresh view. Missing evidence still fails closed.
- At nine outstanding slots the recorded sender can wait up to 1000 ms for the return queue to drain. RTP capture continues. The PCM and slot clocks are rebased together, without a catch-up burst. During this wait, wall-clock delivery to the model can temporarily fall below 10 FPS. This tests the recorded transport, not live microphone buffering.
- A negative tool result must be consumed before a new decision can be requested. The v4 receiver allows one fixed retry marker per session. A denied action waits one idle media second. An early refusal first gets the original speech-end prompt and can request another decision after three quiet media seconds. This path carries no old action arguments. Newer proposals, changed views and cancellations invalidate pending checks. A later ordinary reminder can still be used within its original budget.

## Normal sessions

Times are medians in milliseconds from speech end. First submit measures the start of a posted input. Observation measures its settled video readback. Save return is the native key response on verified transfers. End includes failed sessions. Verified end excludes them. Clean path end includes verified runs with no early or post-speech rejection and no backpressure. Exit timing excludes the independent judge. A dash means no observation. Echo flags are a review of receipt wording in the model transcript, not microphone measurements.

| Group | Exact | Verified | Verified + finish | Selection | Transfer | Echo |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SGLang prior | 10/10 | 9/10 | 9/10 | 4/5 | 5/5 | 0/10 |
| SGLang new | 10/10 | 10/10 | 10/10 | 5/5 | 5/5 | 0/10 |
| Transformers new | 10/10 | 10/10 | 10/10 | 5/5 | 5/5 | 0/10 |

| Group | First submit | Observed | Save return | Request to exit | End | Verified end | Clean path end | Max end |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SGLang prior | 1764.5 | 2503 | 3291 | 1205 | 5125 | 5135 | 5135 | 7130 |
| SGLang new | 1748.5 | 2458.5 | 3284 | 1180 | 5318 | 5318 | 5199 | 11326 |
| Transformers new | 2574 | 3298.5 | 7150 | 1161.5 | 6206 | 6206 | 5290 | 13383 |

| Group | Early refusal recovered | Post-speech denial recovered | Denied end | Retry markers | Marker to new call | Clean path N |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| SGLang prior | – | – | – | 0 | – | 9 |
| SGLang new | 1/1 | 1/1 | 11326 | 1 | 1561 | 8 |
| Transformers new | 1/1 | 2/2 | 12778 | 2 | 1506.5 | 7 |

The new SGLang cohort passed all ten sessions. The preceding cohort had ten exact outcomes and nine fully verified sessions. Final state correctness did not change. Median time to exit increased by 193 ms. Among the nine input pairs with a verified finish on both builds, the paired median change was +64 ms. The new client had no natural backpressure during these ten sessions. A difference of one trial on reused materials is insufficient evidence of a general reliability improvement.

Both new workers completed all five selections and five transfers. The 4B locator request took 623 ms at the median with SGLang and 1404 ms with Transformers. This includes snapshot and transport. A shorter localization request does not guarantee a faster final save. Across these two arms, 69/69 submitted results were consumed and all 3260 offered video slots were accepted. Aggregate receiver rates were 9.983 and 9.990 FPS respectively. All 20 produced spoken output. None showed a tracked echo of the receipt wording. M4 and planner counts were zero.

An early refusal in each arm was followed by a fresh call after the speech-end prompt. In SGLang copy63 a type proposal before editor focus was denied at +1318 ms. A save was refused at +2086 ms. Both negative results were consumed by +2942 ms. The denial marker was sent at +3561 ms. The next proposal was a click 1561 ms later. The model independently proposed type, save and finish. The file matched, with one posted edit and one save. The session ended at +11326 ms. Transformers copy64 and copy65 also resumed after denials. These are observations of event order. They do not establish that the prompt alone caused the later calls.

## Separate fault comparisons

Each pair uses the SGLang locator and the same original WAV and fixture. The previous executable came from a clean archive of 366e9bd. The current executable was ffc065a. The local operator instrumented the first actual native click attempt once. No tool name, target, coordinates, task state, positive result or expected answer was injected.

- **delayed_slots** holds local RTC slot confirmations for 1270 ms starting at the native click submission. It does not hold model replies, RTP, capture or audio. This exercises delayed acknowledgments, not a total network outage. Old clients may disconnect before release. Blocked to fresh measures the interval from backpressure until a usable confirmation. Clock hold measures the subset of time during which the recorded sender deferred media submission.
- **denied_click** substitutes an invalid all-zero frame digest in the first click. The unchanged guest guard rejects it before posting any input. All later proposals must come from the model. Retry to new call measures time from the special marker to the next proposal, not to completion. Older clients have only the ordinary and focus reminders.

A missing marker time does not imply that no new action was proposed. The event log includes the actual sequence. The two experimental conditions are not pooled with the main completion scores.

| Fixture | Fault | Build | Injected | Verified | Finish | Blocked to fresh | Clock hold | Retry to new call | Clicks | Edits | Saves | End |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| pick66 | delayed_slots | previous | 1 | 0 | 0 | – | 0 | – | 1 | 0 | 0 | 2742 |
| pick66 | delayed_slots | current | 1 | 1 | 1 | 789 | 373 | – | 1 | 0 | 0 | 5555 |
| copy64 | denied_click | current | 1 | 1 | 1 | – | 0 | 1560 | 1 | 1 | 1 | 13367 |
| copy64 | denied_click | previous | 1 | 0 | 0 | – | 0 | – | 0 | 0 | 0 | 5184 |
| pick63 | denied_click | previous | 1 | 1 | 1 | – | 0 | – | 1 | 0 | 0 | 14326 |
| pick63 | denied_click | current | 1 | 0 | 0 | – | 0 | 1397 | 0 | 0 | 0 | 9120 |
| copy65 | delayed_slots | current | 1 | 1 | 1 | 741 | 325 | 1526 | 1 | 1 | 1 | 10447 |
| copy65 | delayed_slots | previous | 1 | 0 | 0 | – | 0 | – | 1 | 0 | 0 | 2681 |

Both earlier delayed-slot sessions ended with a pacing failure. The selection had already landed but lacked readback. The transfer had not been edited. Both current sessions recovered, with exactly one posted click each and a single edit and save in the transfer. There was no duplicated input. These two controlled delays do not establish a recovery rate for production networks.

Both builds finished one of two forced refusals. The current model proposed a fresh click in both trials. In copy64 the earlier build tried to type without switching focus, then attempted to save without an edit. The current build regained focus and saved the correct file. In pick63 the previous build succeeded after a delay. The current model retargeted the radio button and the locator returned the same normalized point (279, 748) on both attempts. Only the first attempt was deliberately denied. The guest refused the second before posting, without identifying which guard failed. The subsequent finish was rejected because no change was observed. No click was delivered. The next diagnostic should distinguish freshness, frame mismatch and scope refusals without weakening input guards.

The samples distinguish renewed decision-making from a successful action. Refusal recovery remains open. The isolated probes use the same restricted recorded-audio setup as the normal tests.
