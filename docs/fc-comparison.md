## FC unit pacing in the recorded desktop benchmark (#6)

The rate of a second input after an acknowledged first input rose from 4/17 to 10/17 (+35.3 percentage points). Requiring a post-action window and an acknowledged reply for both inputs reduced the change to 4/17 versus 7/17 (+17.6 points). Only B improved on the stricter measure (2/9 to 5/7). C moved from 2/8 to 2/10. Verified tasks fell from 1/20 to 0/20. These are descriptive results from small batches. Prompt wording, the result format, replay protection and timing changed together.

The continuous reference used [458044d](https://github.com/flagos-ai/FlagDive/commit/458044de57b86961f20d0b2b62f30127199b95ff). The new attempts used [bf5dfe2](https://github.com/flagos-ai/FlagDive/commit/bf5dfe206544affa5563480c88ad775a56d5dc2b). Both batches were audited with [a3d3350](https://github.com/flagos-ai/FlagDive/commit/a3d3350). Only the RTC clock and pixel controller changed among hashed runtime inputs. The two original recordings, model, 10-frame configuration, Pi, native helpers and relay were held fixed. Each trial used new random materials on the same Mac. The runner used no task transcript, session retry, microphone, OCR, alternate model or fallback. Only B included scoped AX elements. See [method and instructions](pixels.md).

| Batch | First input ACK | Later post | Confirmed pair | Source or page | Verified | Disk |
|---|---:|---:|---:|---:|---:|---:|
| Continuous three B | 5/5 | 0/5 | 0/5 | 0/5 | 0/5 | 0/5 |
| Continuous three C | 4/5 | 1/4 | 1/4 | 1/5 | 0/5 | 0/5 |
| Continuous excerpt B | 4/5 | 2/4 | 2/4 | 4/5 | 1/5 | 1/5 |
| Continuous excerpt C | 4/5 | 1/4 | 1/4 | 3/5 | 0/5 | 0/5 |
| **Continuous total** | 17/20 | 4/17 | 4/17 | 8/20 | 1/20 | 1/20 |
| FC three B | 4/5 | 2/4 | 2/4 | 2/5 | 0/5 | 0/5 |
| FC three C | 5/5 | 3/5 | 0/5 | 0/5 | 0/5 | 0/5 |
| FC excerpt B | 3/5 | 3/3 | 3/3 | 2/5 | 0/5 | 0/5 |
| FC excerpt C | 5/5 | 2/5 | 2/5 | 4/5 | 0/5 | 0/5 |
| **FC total** | 17/20 | 10/17 | 7/17 | 8/20 | 0/20 | 0/20 |

Later posts and confirmed pairs use the trials with an acknowledged physical input as denominator. All other columns include every attempt. A confirmed pair needs two actual posts, new frames matching post-action windows, correlated results and server acknowledgments. Two posts in an unchanged window can qualify. A source or page must be the requested one. The independent judge reads the draft after disconnection, and the scorer separately checks file contents.

| Measurement | Continuous | FC |
|---|---:|---:|
| Delivered calls / consumed receipts | 22 / 22 | 78 / 74 |
| Actual inputs / consumed receipts for inputs | 22 / 22 | 37 / 33 |
| Rejected while speech was in progress | 0 across 0 runs | 34 across 9 runs |
| Server invalid_function_call / local argument errors | 1 / 0 | 2 / 0 |
| No new request after first input ACK, speech only / silence | 4 / 9 | 6 / 1 |
| RTP decode / sampled slots per wall second | 10.00 / 10.00 | 10.00 / 7.63 |
| Mean post to result submission, paired events only | 2.51 s (22) | 1.10 s (33) |
| End of submitted speech to first post, seconds (runs) | 3.08 (17) | 2.17 (18) |
| Nominal end of recording to first post, seconds (runs) | 3.08 (17) | 4.21 (18) |
| First ACK to later post, seconds (runs) | 4.70 (4) | 2.70 (10) |
| Start of media to first post, seconds (runs) | 12.95 (17) | 13.95 (18) |
| Late posts / stale submissions / M4 delta | 0 / 0 / 0 | 0 / 0 / 0 |

### What changed in the traces

- The two-call neutral-frame challenge passed once with a 650 ms handler delay, two acknowledged calls, an exact random value and 160/160 frames. The real-window batch had 4,230/4,230 accepted slots including 23 masks and 26 repeated slots. One run ended before the recording finished. The earlier selection of 10 frames per model second still applies. Waiting at each boundary stretched delivery by 2.00 s on average for 19 complete recordings. Input latency from stream start increased despite faster receipt handling.
- Fourteen sessions completed with aligned wire events and FC boundaries. Twelve reached the stall timeout and two reached the action limit. Four more sessions stopped on lost window scope or uncertain input. Two server errors preceded delivery of a valid follow-up or initial call. The API does not expose enough information to separate generation from parsing.
- In the three-app C trials, three second inputs ended without a confirmed post-action window. Two B runs reached Safari but exhausted the dispatch budget. In the excerpt trials, B4, C7 and B10 returned to Finder after opening the source. They chose an application switch instead of switching documents. C1 and C3 read the random value accurately and spoke about creating a document without dispatching another tool. No run posted text.
- Keep the per-unit barrier in the recorded benchmark. Avoid delaying live microphone packets. Next, isolate the permission and window-switch wording, count early refusals separately from the action budget, and test suppression of repeated double-clicks without guessing a replacement action. Continue to report the first attempt independently of recovery.

### Per-attempt record

Trials ran in order within each block. Early refusals count requests received before the last audio packet. A final refusal can be delivered as the server consumes the last pending reply after the 12-call dispatch limit. Each row represents a new session. Only posted inputs appear in the action column. The six flags indicate an acknowledged input, a later input, two observed and acknowledged inputs, the required source view, a verified draft and exact disk contents, in that order. The video checks confirm window identity. They do not establish that every click hit its intended control.

#### Three apps

| Run | Calls / ACKs | Early refusals | Posted | Windows | Evidence | End |
|---|---:|---:|---|---|---|---|
| C1 | 8/7 | 5 | click → double_click | finder | `Y Y – – – –` | scope lost |
| B2 | 12/12 | 5 | click → double_click → click → double_click → switch_app | finder → page | `Y Y Y Y – –` | limit |
| C3 | 7/6 | 5 | click → double_click | finder | `Y Y – – – –` | unverified input |
| B4 | 1/1 | 0 | click | finder | `Y – – – – –` | stalled |
| C5 | 3/3 | 2 | double_click | finder | `Y – – – – –` | stalled |
| B6 | 1/1 | 1 | — | finder | `– – – – – –` | invalid_function_call |
| C7 | 8/7 | 5 | click → double_click | finder | `Y Y – – – –` | unverified input |
| B8 | 1/1 | 0 | click | finder | `Y – – – – –` | stalled |
| C9 | 1/1 | 0 | click | finder | `Y – – – – –` | stalled |
| B10 | 13/13 | 5 | click → double_click → click → switch_app → click | finder → page | `Y Y Y Y – –` | limit |

#### File excerpt

| Run | Calls / ACKs | Early refusals | Posted | Windows | Evidence | End |
|---|---:|---:|---|---|---|---|
| C1 | 1/1 | 0 | double_click | finder → source | `Y – – Y – –` | stalled |
| B2 | 8/8 | 3 | click → double_click → double_click → double_click → switch_app | finder → draft | `Y Y Y – – –` | stalled |
| C3 | 1/1 | 0 | double_click | finder → source | `Y – – Y – –` | stalled |
| B4 | 2/2 | 0 | double_click → switch_app | finder → source → finder | `Y Y Y Y – –` | stalled |
| C5 | 1/1 | 0 | double_click | finder → source | `Y – – Y – –` | stalled |
| B6 | 0/0 | 0 | — | finder | `– – – – – –` | invalid_function_call |
| C7 | 2/2 | 0 | double_click → switch_app | finder → source → finder | `Y Y Y Y – –` | stalled |
| B8 | 1/0 | 0 | double_click | finder | `– – – – – –` | unverified input |
| C9 | 5/5 | 3 | click → double_click | finder | `Y Y Y – – –` | stalled |
| B10 | 2/2 | 0 | double_click → switch_app | finder → source → finder | `Y Y Y Y – –` | stalled |
