# GUI-Owl 4B inference on the isolated desktop

Phase 1 follow-up to #8 and #6. [Setup](README.md) · [Fixed screenshots](engine-static.csv) · [Live desktop trials](engine-trials.csv) · [Speech boundary experiment](speech-end.md)

## What changed

The experimental profile in 73b5ca1 replaces the inference engine of the point locator only. Both workers used the same 4B Instruct checkpoint, pinned prompt, greedy decoding, response parser and GPU. Both remained resident on one H100. Observed device usage rose from about 9.4 to 21.6 GiB with the second worker loaded. This is a co-residency measurement, not a comparison of isolated peak memory. No new dependency runs on the client.

In the measured deployment the SGLang worker had local-only loading and image cache settings supplied at launch. We warmed it with a synthetic 1024 × 768 image. Its first inference took 24.787 s after model loading. Subsequent probes took 211 and 207 ms. The packaged worker performs a synthetic warmup before accepting HTTP requests. The figures below exclude startup and compilation.

## Identical input check

For each material, we replayed the same initial PNG and the first model-supplied target from the previous 1000 ms experiment to both workers, alternating order. No desktop action was executed. Both hit 10/10 regions. Nine points were identical in display pixels and the other differed by one pixel vertically. Median inference fell from 965.5 to 206.5 ms and median HTTP round trip from 1108 to 348 ms, excluding acquisition. This comparison isolates the locator. It does not measure agent success.

## Fresh desktop sessions

MiniCPM-o 5.5 used 1000 ms units and 10 Hz X11 video. Each worker saw five Chromium row selections and five Chromium-to-Mousepad transfers. Pairs shared material, initial browser content and Mandarin audio hashes. Order alternated. Each trial started new windows. The agent had no transcript, AX, DOM, OCR, manual intervention, M4, extra planner or task replay. Each accepted target required a fresh full-size capture. The Pi dispatcher rechecked the view and the guest validated input. A separate judge verified the selected row or exact saved bytes after revocation. Only a posted, observed edit and save count for transfers.

| Worker | First hit / trials | Selection | Transfer | Verified | Decoded FPS | Frames accepted | Receipts consumed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | 10/10 | 5/5 | 5/5 | 10/10 | 10.005 | 1800/1800 | 31/31 |
| SGLang | 10/10 | 5/5 | 2/5 | 7/10 | 9.997 | 2010/2010 | 32/32 |

Medians in seconds after speech end. First submit is the submission time of the first posted action. Observation marks the first settled post-action view. Save is the Ctrl+S submission on verified transfers, with different denominators when failures occur. Session end includes failures.

| Worker | Fresh proposal | First submit | Local return | Observation | Save | Session end |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | 1.129 | 2.576 | 3.021 | 3.338 | 4.008 | 8.601 |
| SGLang | 1.147 | 1.838 | 2.245 | 2.595 | 3.362 | 8.184 |

Per-event medians in milliseconds. Location includes capture, inference and other costs such as network, encoding and parsing. Independent medians need not sum. The last two intervals include only posted clicks.

| Worker | Lookups | Snapshot | Inference | Other | Location | Submit to return | Return to observation |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | 10 | 304 | 970.5 | 156.5 | 1456.5 | 477 | 337 |
| SGLang | 12 | 277.5 | 216.5 | 144 | 638.5 | 441.5 | 330 |

The CSV uses milliseconds, blank cells for missing events, and pipes for ordered lists within one trial. The first hit is scored against the requested row or the editable area. The goal is the correct click or save submission on an exact result. The independent verification flag additionally requires observed execution and a clean stream.

The faster worker reached the first posted submission earlier on 7/10 pairs, with a median paired improvement of 763 ms across all ten. Four of five selections improved. Only two transfers passed in both arms. In those two the median time to the save command fell from 4033.5 to 3362 ms. Two late first submissions in the accelerated group (7.721 and 8.684 s) reflect refused commands and recovery. Both trials failed verification.

All 20 speech trials are included. A transient X11 BadWindow diagnostic occurred during Transformers copy65 fixture startup. The same launch completed its checks, showed the expected browser and blank editor, and ran once. The speech-end guard requested a new decision once for Transformers and twice for SGLang. All three trials passed. The separate post-receipt reminder fired on two and five trials respectively. All M4 counter deltas and planner request counts were zero.

## Failures and next test

The [cross-application event traces](engine-events.csv) replace call IDs with trial-local ordinals. Event times are relative to the end of the one prerecorded utterance. Locator detail is duration in ms. A tool result and a server acknowledgment are different events.

- In SGLang copy63, the editor click landed. A masked transition invalidated the pending action generation. The queued edit was rejected. Without an edit, save and finish were refused. A later click was denied before posting. No bytes were saved.
- In SGLang copy64, MiniCPM-o requested typing before focusing the editor. After the refused edit and save, the single receipt reminder prompted a click. The editor gained focus and the server acknowledged that click at +8.928 s. No further action arrived before termination at +22.032 s.
- In SGLang copy65, the initial click was denied before posting, which retired a dependent edit. The guest returns a generic denial, so the exact cause is unresolved. After the reminder, a new click succeeded. The server acknowledged the focus change at +9.953 s. The session stalled at +23.212 s without another edit proposal.

Keep the accelerated path opt-in. These ten pairs support faster localization but cannot attribute the three failures to the engine. The model chose different action sequences even before localization. In the last two failures, the one reminder had already been spent when focus changed. Test a bounded fresh decision after verified focus progress, with cancellation and view checks intact. Do not replay a rejected write. Instrument guest denials to distinguish view age, changed pixels and authorization. Neither these two task types nor a locator-assisted run establish general GUI reliability.
