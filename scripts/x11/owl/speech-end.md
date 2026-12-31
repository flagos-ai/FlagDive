# Continuing after speech with point-only GUI-Owl 4B

Phase 1 follow-up for #6 and #8. [Anonymized trials](speech-end.csv) · [locator protocol](README.md) · [clock experiment](../cadence.md).

## Setup

MiniCPM-o 5.5 received real X11 video at 10 FPS and prerecorded Mandarin without a transcript. It proposed each action. On a click, GUI-Owl 4B received a single fresh full-size screenshot and a target description and returned a point. The Pi executor checked the current authorized view before posting. No AX, OCR, DOM, M4, additional planner, manual completion or task audio replay. We checked recording hashes, material equality, the source image, actual posted positions, the final selection or saved file, and the M4 counter for each scored trial.

The paired arms share controller 203005f. The **control** uses the original 1000 ms service with 10 frames per unit. The **short** arm uses the separate 200 ms service with two frames per unit. The order alternates across the two tasks and five materials. The **before** group uses archived c7a3078 with the same short service and locator. It ran afterward, with fresh windows on the same inputs. This separates the timing change from the introduction of the locator. The small, ordered groups do not establish general reliability.

Before the editor setup fix, the first copy62 attempt in each paired arm opened a recovery dialog instead of the trial document. Both attempts failed after speech. Both are separate environment failures, excluded from the clean comparison. We retained those records, applied the guest fixture from 0c4b3d4 to every scored transfer, and used the original material for the replacements. No valid failure was replaced. Selection fixtures did not involve the editor.

## Protocol

In the recorded isolated session the last PCM packet establishes the instruction boundary. The controller waits for the model to process it and for a newer delivered frame with unchanged view identity. If a speaking refusal already occurred it can request a decision immediately once previous results are consumed. Without an early refusal it allows 2.4 s for a spontaneous proposal. The eligibility window closes at 4 s. A fresh proposal supersedes the marker. Server cancellation still retires outstanding inputs. A request to reconsider has no target, coordinates or arguments. Pi executes only new native calls. Neither a marker nor a call proves the document changed.

| Arm | New proposal | Posted input | Selection | Transfer to disk | Exact state | Clean verification |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Control | 10/10 | 10/10 | 5/5 | 5/5 | 10/10 | 10/10 |
| Short | 10/10 | 9/10 | 5/5 | 2/5 | 8/10 | 7/10 |
| Before | 2/10 | 1/10 | 0/5 | 1/5 | 1/10 | 1/10 |

| Arm | FPS | First proposal | First submit | First local return | Receipt P50 | Session end |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Control | 9.985 | 1.144 | 2.638 | 3.061 | 0.708 | 6.706 |
| Short | 9.992 | 0.666 | 2.281 | 2.728 | 0.451 | 6.560 |
| Before | 9.992 | 1.032 | 2.819 | 3.220 | 0.575 | 13.955 |

Times in seconds. The first non-finish proposal, first posted action submission, local input return and session end are medians from speech end. A missing event is excluded only from its own latency. Receipt P50 pools tool-result submission to confirmed consumption, including denials. Clean verification requires exact pixels or bytes, observed relevant actions, an error-free session and complete input. The transfer column uses this strict grade. Session end includes failures. A session can stop before achieving the goal.

## Findings

- At 200 ms the archived controller saw two trials with a new non-finish proposal, one with a finish proposal only, and seven with no post-speech proposal. One trial posted any input. The updated controller saw ten trials with a new non-finish proposal, nine with posted input and seven verified. Both 200 ms controllers refused 26 calls during speech. The earlier controller has only one posted trial, so its first-submit median cannot support a latency comparison.
- All eight short-arm speech markers preceded new non-finish calls and posted inputs. Six led to verified success. The other two trials made new proposals spontaneously. No denied call ID was posted later. Short sessions consumed 61/61 results, control sessions 31/31.
- Short submitted earlier on all five selections (2.088 vs 2.529 s median). It was slower on all four transfers where both arms posted an input. Among the two transfers verified in both arms, the median save command arrived after 5.564 vs 4.095 s. Across the nine pairs with inputs on both sides the median paired first-submit improvement was 136 ms. Different denominators make a difference of aggregate medians a poor estimate of a typical speedup.
- Short transfer failures differed. On copy63 the model requested finish after focus, before typing. Later writes were blocked. On copy64 a type request failed the focus check, dependent save was stale and no input was posted. On copy65 the file was correct but an extra native call arrived during draining. That trial failed clean verification. These remain separate from missing post-speech proposals.
- Keep the control as the default. Next isolate premature finish and focus recovery without weakening serial input guards or discarding failures. The test used WAV boundaries and does not measure microphone VAD or live barge-in.
