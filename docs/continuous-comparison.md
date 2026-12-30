# Continuous sampling and short-term memory (#6)

The primary outcome is an exact saved file. Each attempt needs a valid single-session trace, the required source views, a posted text action in the authorized draft, a matching independent application read and an exact disk comparison. Missing or failed sessions stay in the denominator. A spoken answer, an input event or a model finish request alone cannot pass.

The previous [FC barrier batch](fc-comparison.md) had 0/20 exact completions. [Execution code](https://github.com/flagos-ai/FlagDive/commit/087c66cb3d644ab808d9fec6d89d3c37bd9461f9) and [scorer](https://github.com/flagos-ai/FlagDive/commit/bd16cd035b93903d284d168880bbd97c31a06480) for the current batch use [the same tasks](pixels.md), original audio hashes, fresh materials and native applications on the same Mac. The model is MiniCPM-o 5.5. Neither arm receives a transcript. B can recall recent scoped AX observations. C gets pixel video and action receipts. The post-session judge has no path back to the model.

These trials used `--recover` with recorded audio. After a qualifying stall, the controller may resend the same original PCM once in the same session. It never replays a desktop action. Recovery outcomes are a subset of the total, with no extra attempts added. New descriptions, continuous timing, short history and recovery were tested together. They cannot be assigned individual effect sizes from this batch.

| Task and group | First pass | Audio replay | Posted after replay | Recovered | Final | Server FC errors | Slots/s |
|---|---:|---:|---:|---:|---:|---:|---:|
| three B | 0/5 | 1/5 | 1/5 | 0/5 | 0/5 | 3 | 9.994 |
| three C | 0/5 | 1/5 | 1/5 | 0/5 | 0/5 | 3 | 9.997 |
| excerpt B | 1/5 | 2/5 | 2/5 | 0/5 | 1/5 | 2 | 9.974 |
| excerpt C | 1/5 | 4/5 | 4/5 | 1/5 | 2/5 | 0 | 9.999 |
| **Total** | 2/20 | 8/20 | 8/20 | 1/20 | 3/20 | 8 | 9.991 |

**3/20 final successes (15%), including 2/20 on the first pass and 1/8 after replay.** All three were in the file-excerpt task. The 10 three-app attempts had no verified write. Across the excerpt attempts, all six switches requested while the source was in front used the same-application command. The previous batch had three switches from the source, all to another application. No task-specific routing chose these actions.

All three successful files were verified independently after a stall. The model never called `finish` on those runs. On the monitored M4 bridge, the request counter was unchanged across the batch.

## Outcome checks

| Evidence | Previous | Continuous |
|---|---:|---:|
| Slots/s, mean of runs | 7.631 | 9.991 |
| RTP decode FPS | 9.999 | 9.996 |
| Initial confirmed input | 17 | 12 |
| Later post after that ACK | 10 | 12 |
| Pairs with frame and result evidence | 7 | 10 |
| Required source or page reached | 8 | 8 |
| Runs with text posted | 0 | 4 |
| Exact draft and disk | 0 | 3 |
| Late / stale / M4 delta | 0 / 0 / 0 | 0 / 0 / 0 |

6662/6667 submitted video slots were accepted, including transitions. 35 structured calls were delivered and 33 results were acknowledged. 10/20 sessions had complete wire evidence. There were 0 client argument decoding errors. The endpoint only exposes completed calls and error events. The raw origin of a rejected function call remains unresolved.

- excerpt C1 posted text 29.03 s after the end of the initial instruction. The text failed the exact content check after one audio replay (no finish request).
- excerpt C3 posted text 32.09 s after the end of the initial instruction. The text matched both the live draft and disk after one audio replay (no finish request).
- excerpt B6 posted text 19.11 s after the end of the initial instruction. The text matched both the live draft and disk on the first pass (no finish request).
- excerpt C7 posted text 15.00 s after the end of the initial instruction. The text matched both the live draft and disk on the first pass (no finish request).

Eight sessions failed before the first valid call, including six three-app attempts. Two other sessions stopped after losing post-action evidence. The previous batch had two server errors, one before any valid call. Of the 12 attempts with an acknowledged real input, all 12 posted a later action, including runs with replay. Two of the 12 lacked a confirmed second result. The higher continuation rate excludes the eight early failures. In three-app C5 the model read the browser marker correctly, then described the window as a different application and switched away. Host window identities remained private. The excerpt trials show a different failure mode. C1 reached the correct empty document and typed the same wrong digits it had spoken. B2 carried the correct source data in its AX history but never posted text. This sample does not establish a benefit for AX or identify the cause of unparsed calls.

### Per-attempt record

Trials ran in order within each block. Replay means one additional copy of the original recording in the same session. A post after replay still needs an independent final check. Each row represents a new session. Only posted inputs appear in the action column. The six flags indicate an acknowledged input, a later input, two observed and acknowledged inputs, the required source view, a verified draft and exact disk contents, in that order. The video checks confirm window identity. They do not establish that every click hit its intended control.

#### Three apps

| Run | Calls / ACKs | Replay | Posted | Windows | Evidence | End |
|---|---:|---:|---|---|---|---|
| C1 | 0/0 | – | — | finder | `– – – – – –` | invalid_function_call |
| B2 | 0/0 | – | — | finder | `– – – – – –` | invalid_function_call |
| C3 | 0/0 | – | — | finder | `– – – – – –` | invalid_function_call |
| B4 | 0/0 | – | — | finder | `– – – – – –` | invalid_function_call |
| C5 | 5/5 | – | click → switch_app → switch_app → switch_app | finder → page → finder → page | `Y Y Y Y – –` | deadline |
| B6 | 2/2 | Y | click → double_click | finder | `Y Y Y – – –` | deadline |
| C7 | 2/1 | Y | click → double_click | finder | `Y Y – – – –` | unverified input |
| B8 | 2/1 | – | click → double_click | finder | `Y Y – – – –` | unverified input |
| C9 | 0/0 | – | — | finder | `– – – – – –` | invalid_function_call |
| B10 | 0/0 | – | — | finder | `– – – – – –` | invalid_function_call |

#### File excerpt

| Run | Calls / ACKs | Replay | Posted | Windows | Evidence | End |
|---|---:|---:|---|---|---|---|
| C1 | 3/3 | Y | double_click → next_window → type | finder → source → draft | `Y Y Y Y – –` | stalled |
| B2 | 2/2 | Y | double_click → next_window | finder → source → draft | `Y Y Y Y – –` | stalled |
| C3 | 3/3 | Y | double_click → next_window → type | finder → source → draft | `Y Y Y Y Y Y` | stalled |
| B4 | 4/4 | Y | double_click → double_click | finder | `Y Y Y – – –` | deadline |
| C5 | 3/3 | Y | double_click → double_click | finder → source | `Y Y Y Y – –` | stalled |
| B6 | 3/3 | – | double_click → next_window → type | finder → source → draft | `Y Y Y Y Y Y` | stalled |
| C7 | 3/3 | – | double_click → next_window → type | finder → source → draft | `Y Y Y Y Y Y` | stalled |
| B8 | 0/0 | – | — | finder | `– – – – – –` | invalid_function_call |
| C9 | 3/3 | Y | double_click → next_window | finder → source → draft | `Y Y Y Y – –` | stalled |
| B10 | 0/0 | – | — | finder | `– – – – – –` | invalid_function_call |

## Separate tool wording diagnostic

After the main batch, the three-app task was repeated with fresh fixtures. Only the eight wire descriptions were replaced with those from `458044d`. All parameter schemas, order, recorded input, scheduling, playback limits and guards were checked against the continuous build. These two observations do not enter the rates above.

- C1 had 1 delivered call, 1 receipt and 0 server invalid-function errors. The scorer returned `no_write`.
- B2 had 2 delivered calls, 2 receipts and 0 server invalid-function errors. The scorer returned `page_not_observed`.

Neither control produced the requested result, even with an audio replay. Two controls are insufficient to isolate the effect of the descriptions on rejection rates.
