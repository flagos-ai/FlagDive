# Where a desktop call disappears

This is a Group C transport and execution diagnostic for [#6](https://github.com/flagos-ai/FlagDive/issues/6) and [#8](https://github.com/flagos-ai/FlagDive/issues/8). Use the [console trial protocol](README.md). The model was MiniCPM-o 5.5 at a requested 10 frames per one-second unit. Each batch used the same pair of prerecorded Mandarin WAV files (checked by digest) against fresh random rows and codes. No text prompt with the task, AX, OCR, DOM, clipboard, extra decision model, M4, human intervention, audio replay or reconnect. Keep this separate from live microphone tests and official suites.

## Evidence

1. In all seven baseline trials with XML-like transcript text, the service completed only a message. No native call reached the client. The deployed gateway's download handler forwards the WebSocket JSON unchanged. The Mac dispatches only a validated `response.function_call_arguments.done`. Transcript fragments, audio, response summaries and partial arguments have no dispatch path.
2. The [upstream FC guide](https://github.com/sgl-project/sglang-omni/blob/b709d3a1515abbab37357a09f1ccf9c1a66d4654/docs/cookbook/minicpm_o_5_5.md#fc-session-and-tool-flow) separates speech from control tokens. The [reference adapter](https://github.com/sgl-project/sglang-omni/blob/b709d3a1515abbab37357a09f1ccf9c1a66d4654/sglang_omni/models/minicpm_o/session_adapters.py#L1269-L1324) reads tool boundaries from non-spoken IDs. Its XML parser can tolerate surrounding text. Special-token masking does not prevent ordinary tokens from spelling XML.
3. Offline, the reference methods were run on the seven concatenated strings, using synthetic slot IDs and a decoder stub that returned halves of each string. In the speech slot or without control delimiters, 0/7 yielded calls. Between explicit non-spoken tool boundaries, 7/7 produced at least one parsed function (11 total), including across a budget boundary. A simulated abort produced none. No parsed text was executed. This tests parser behavior only. It cannot recover the tokens actually sampled, validate every argument or establish the deployed implementation.
4. In the live handshake the service refused required tool choice, instructions, post-audio instructions and per-session FC sampling. Its unit event had media timing and a unit ID. The error event had no generated block or parser stage. An `invalid_function_call` error can therefore be localized to the service boundary, but assigning it to one specific decoding or validation failure would require additional evidence.

## Inspect a new log

Run `node scripts/x11/channels.cjs PATH/TO/events.jsonl`. The read-only report counts native events, errors, acknowledgments and posts separately. It looks for XML or recognized JSON tool signatures, including fragments split across deltas. It also counts markers recorded before the display filter. An unbound legacy marker cannot be attributed to a particular response. A message can overlap a separate real call. Correlate by response ID before drawing conclusions. The filter drops further transcript and audio deltas for a marked response. It cannot recall already-delivered audio. These trials had no speaker output.

For deployment operators, correlate only the affected session, event, unit and response on the inference host. Record the slot, presence of start/end markers, budget/abort status, parsed tool count, schema rejection category and projected event type. Do not log private reasoning, argument values, audio or images. The management connection here reaches the relay only. The upstream checkout is a reference, not a verified build ID for the inference host.

## Same-task batches

See [trial rows](channels.csv). Each batch comprises five selection and five copy-to-editor trials. All actions keep the same privileges. Native counts below are trials with at least one formal call, including rejected calls. A posted input or finish alone does not count as success.

- 21–25 used the prior five tools with separate x and y ([ebb050a](https://github.com/flagos-ai/FlagDive/commit/ebb050a)). The seven XML messages included three transcripts containing the correct code with no native input.
- 31–35 used one computer tool with one required action string. All 13 requests provided the single verb click without coordinates. Three were rejected during speech. The other ten failed local argument checks. All 13 refusals received matching acknowledgments.
- 41–45 used one computer tool with a required action plus independent optional x, y, text and key fields. The service accepted the schema at setup. Nine runs ended in service errors and one had a JSON tool signature inside a message. No executable call arrived.
- 51–55 returned to named tools. Each takes at most one required argument. A click uses a normalized comma-separated point. No target, value or action is supplied by the controller.

| Batch | Trials with tool syntax in speech | Server invalid call | Native | Posted | Exact pick | Exact disk | Decode fps |
|---|---:|---:|---:|---:|---:|---:|---:|
| 21–25 | 7/10 | 2/10 | 1/10 | 1/10 | 1/5 | 0/5 | 9.99 |
| 31–35 | 0/10 | 4/10 | 8/10 | 0/10 | 0/5 | 0/5 | 10.01 |
| 41–45 | 1/10 | 9/10 | 0/10 | 0/10 | 0/5 | 0/5 | 10.00 |
| [51–55](https://github.com/flagos-ai/FlagDive/commit/eeb5ae6) | 1/10 | 0/10 | 8/10 | 5/10 | 0/5 | 2/5 | 10.01 |

In 51–55 all 2,500 submitted frames were acknowledged, with 12 held slots and zero masked captures. All 14 result receipts arrived, including refusals. Nine sessions reached the idle limit. The one finish had a wrong selection. None combined an exact result with a confirmed finish. The protocol is still experimental.

These are serial samples with independent materials, not a paired estimate. The model, audio digests, desktop layout, guard, judge, timing and Pi execution path are shared. Presentation of tool names, descriptions, arguments and refusal feedback varied. In batches 41–45 and 51–55 a diagnostic also recorded the names of available event fields locally. It did not change the payload. All batches had zero M4 or external planner requests.

- In copy52 and copy53 the model chose click → type → Ctrl+S with three acknowledged native calls per trial. The disk judge matched both random codes. The first input occurred 4.447 s and 1.678 s after speech. The save chord was posted at 6.547 s and 5.546 s. These measure input delivery, not filesystem commit time. Both sessions stopped at the idle limit after saving, without finish.
- In pick52, pick53 and pick55 the click reached a different row. The model also emitted finish in pick55, a false completion. In pick54 the call had brackets around the point and failed strict validation. In copy54 and copy55 the model supplied the right code but attempted to type while Chromium still had focus, so the guard refused input. In copy55 a subsequent save chord was also refused.
- A missing native event, an invalid server call, rejected parameters, a permission denial, a misplaced click and a missing finish are different failure modes. The observed response to tool schema changes makes client-side mitigation worthwhile. It does not establish whether the checkpoint, sampling configuration or deployed projection is responsible for producing the wrong slot.

The CSV keeps independent output grades separate from loop state. The markup field counts both detected XML and JSON signatures, including suppressed events. Calls and rejections may overlap a server error later in the same session. An acknowledgment confirms that the service consumed an action result, including a refusal. Timestamps use the end of the injected WAV as zero. An empty timestamp means no matching event. First change is any pixel change after a confirmed post. Decode fps and held slots are defined in the [protocol](README.md). The reported aggregate rate uses summed frame differences and elapsed decode time.

## Isolated server probe for #6

A separate development service used two H100 80 GB GPUs, a FlagScale base image and [SGLang-Omni b709d3a](https://github.com/sgl-project/sglang-omni/tree/b709d3a1515abbab37357a09f1ccf9c1a66d4654) with a local decoder patch. The service applied state-dependent masks to non-spoken tokens, retained wrapper state across budget boundaries and reset it on interruption. The first token permits no action, thinking or a tool wrapper. Empty tool payloads cannot close. Binary/revised speech masks were also adjusted. The upstream FC unit suite passed 17/17. A synthetic comparison with the checkpoint state machine covered 6,968 steps. One real-vocabulary check found the same 124 blocked IDs in the empty tool state. These checks cover grammar, not tool choice. The local checkpoint shards differ in digest from the public release. No unpatched control with identical weights was run.

The Mac sent a static fixture over the native WebSocket at 10 FPS with a prerecorded Mandarin command, one second of leading silence and silence padding to 21 seconds. No desktop actions, external planner or M4 were enabled. The five tools match the X11 named-tool schema. An initial host-side probe with only session tools yielded no call. Adding session instructions and the [SGLive function prompt](https://github.com/sgl-project/sglang-omni/blob/b709d3a1515abbab37357a09f1ccf9c1a66d4654/examples/sglive/gateway/minicpm55.py) after the audio yielded a native click. In two real-time Mac repeats with the prompt, the server accepted 210 images and 1,050 audio packets per trial with no reported audio loss or padding. Both emitted a native click at about 5.5 s from stream start without a detected markup signature. The one recorded point missed the target. A separate simulated click refusal with a random proof field produced no follow-up proof call. No task completion is claimed.

### Test whether the next call uses the result

Use two mock functions, a lookup with no arguments and a submission with one required string. Generate a fresh four-digit value locally for each session. Keep it out of audio, video and instructions. Only return it in the lookup's function_call_output with the original call ID. Check exact equality on the next native submission, irrespective of spoken output. The prerecorded user command asks to look up a pickup code and submit it. There is no live transaction. The base system instruction explicitly names both tools in order. The wait variant additionally requires a single call per turn and waiting for the returned value. The JSON variant only changes the result encoding from a sentence to an object. [Individual trials](receipt-probe.csv) are ordered by run, with timestamps in seconds from stream start. Two HTTP 503 handshakes and a client instrumentation exception are excluded from the completed probes.

| Instructions | Lookup result | Exact second argument | Gap between calls |
|---|---|---:|---:|
| Base | Sentence | 0/3 | 0.93–0.94 s |
| Base | JSON | 0/2 | 0.91–0.92 s |
| One call per turn and wait | Sentence | 3/3 | 5.00–9.06 s |

All eight completed sessions emitted both native calls and accepted all 210 image and 1,050 audio packets each. The [native protocol handler](https://github.com/sgl-project/sglang-omni/blob/b709d3a1515abbab37357a09f1ccf9c1a66d4654/sglang_omni/serve/realtime/protocol.py#L295-L298) forwards the result without the explicit item acknowledgment used by the previous client. The randomized match demonstrates that this service can use the result. Early submission may precede consumption of the result. The traces do not establish where that race occurs. No fixed sleep, fabricated acknowledgment or transcript execution was introduced. This small test does not measure continuous desktop success. Keep #6 in Validation pending real, changing-screen trials.
