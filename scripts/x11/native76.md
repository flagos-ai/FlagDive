# Native tool receipts and serial execution on the same X11 fixtures

[Profile implementation](https://github.com/flagos-ai/FlagDive/commit/038fd9b) · [Setup](README.md#native-tool-receipts-on-51276) · [Paired rows](native76.csv) · [Previous 51278 run](serial.md)

## Deployment evidence

Both endpoints negotiated the model ID `MiniCPM-o-5_5`, 16 kHz input, 24 kHz output and native one-second full-duplex units. Both accepted a ten-frame stack for the scored runs. The model ID alone cannot identify a checkpoint revision.

| Observed property | 51276 | 51278 |
|---|---|---|
| Service | Python 3.12 and websockets 17.4 in the HTTP response | SGLang-Omni 0.3.0, SGLang 1.0.0, Python 3.12.13 in the running container |
| Session instructions and post-audio instructions | Each independently rejected as unsupported | Both accepted |
| Function outputs | Explicit item completion events | Local submission without explicit item completion |
| Advertised stack limit | 60 | 10 |
| Advertised maximum slices, single / stacked | 1 / 1 | 9 / 4 |

The 51278 service uses [SGLang-Omni b709d3a](https://github.com/sgl-project/sglang-omni/tree/b709d3a1515abbab37357a09f1ccf9c1a66d4654) with a local FC decoding patch. The deployment configuration and the four patched source files matched the local checkout by SHA-256. The deployment log recorded 6,968 checkpoint FSM comparison steps and 17 passing FC tests. The local copy matched all 16 shards of its shared source. This does not establish parity with 51276. The latter returned HTTP 404 for the health, version, model list and model information requests. The response header identifies a WebSocket implementation. Both environments have websockets 17.4, and the 51276 inference engine, patch status and weight hashes remain unknown.

## Trial design

Use the same ten shuffled fixtures, recordings and 500 ms lead as the previous serial run. Use fresh Chromium and Mousepad windows on an isolated X11 desktop. Match each WAV by digest and each material file byte for byte. Both profiles use identical function descriptions, Pi dispatch, speech guard, single-writer queue and external file or pixel judge. No transcript hints, AX, OCR, DOM, action replay, M4, auxiliary planner or manual assistance. Only the desktop and prerecorded Mandarin audio reach the model. The judge runs after revocation.

The 51276 run uses a different network route, a fresh tunnel connection for each session, the original PCM event format and no unsupported system or post-audio instructions. The 51278 results come from the earlier aligned arm. This compares two deployments as operated, with one run per matched task. It cannot isolate weights, sampling, architecture, prompt or network effects.

## What happened after a tool result

- Copy62 began transcribing entire rows before the recording ended. The speech guard blocked these proposals. Later calls included an unsupported key, a row with a city name and a save without an edit. A late call during drain ended the session with an error.
- Copy63 sent a click and a type call before the first explicit completion event arrived. The dispatcher observed focus before typing. The model later requested a save and a finish four milliseconds apart. Independent verification passed.
- Copy64 first tried to type into the wrong window. The guard refused input and a subsequent save. After explicit receipts the model clicked the editor, entered the right code and saved. The transcript filter also caught XML during this attempt. Only native tool events reached dispatch.
- Copy66 received both refusal receipts before the server sent an `invalid_function_call` error. There was no raw generation record for this error. It cannot be attributed specifically to sampling or parsing.
- Pick62, 63, 65 and 66 proposed one click each while speech was still playing. Each received an explicit receipt for the refusal and then issued no further call. Pick64 posted three clicks and ended without a selection.

## Outcomes

| Metric | 51276 | 51278 |
|---|---:|---:|
| Exact file | 3/5 | 4/5 |
| Correct selected row | 0/5 | 0/5 |
| Exact outcome | 3/10 | 4/10 |
| Exact with matching observations and clean session | 3/10 | 3/10 |
| Also reached verification via model finish | 3/10 | 2/10 |
| Trials with OS input | 4/10 | 10/10 |
| Trials with a proposal during speech | 6/10 | 0/10 |
| Tool results explicitly acknowledged | 44/44 | 0/33 |
| Server invalid function call events | 1 | 0 |
| Detected transcript markup events | 1 | 0 |
| Median handshake including connection setup | 8.369 s | 1.720 s |
| Median save shortcut after speech, exact files only | 5.033 s | 3.451 s |
| Accepted slots | 2,105/2,106 | 2,050/2,052 |
| Decoded FPS | 9.995 | 10.002 |
| M4 / planner requests | 0 / 0 | 0 / 0 |

One additional 51276 connection timed out before any audio or model input on pick63. A fresh connection for that fixture supplied the scored attempt. Counting all launches gives 3/11 exact. Both failures after input stayed in the ten scored trials. The handshake measures route setup as well as server time. Copy63 and copy65 were correct on both arms. Save dispatch on 51276 took 5.031 and 5.033 s after speech versus 3.395 and 3.250 s on 51278. This measures the shortcut, with final bytes scored separately.

The 51276 median from local result submission to the matching server item completion was 994 ms. A completion event can confirm a refusal. It does not mean a physical action took place or that the model used the result. Under the same minimal session update, all granted capability fields on 51276 matched 51277. Thirteen top-level grant fields differed between 51276 and 51278, including the image limits and support flags for text injection, natural finish and truncation. This identifies a protocol difference only.

In the CSV, `calls` includes native argument-completion events even during drain, `after_speech` counts non-finish proposals dispatched to the controller after the recording, and `next_after_ack` counts non-finish proposals observed after the first explicit ACK. An empty ACK latency or follow-up field means no such measurement was available. Times other than handshake and decode intervals are relative to the recording end. The raw screens and private routes are excluded.
