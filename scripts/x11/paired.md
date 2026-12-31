# Paired native Omni vs legacy on a real X11 desktop

This is a Group C comparison for [#6](https://github.com/flagos-ai/FlagDive/issues/6) and [#8](https://github.com/flagos-ai/FlagDive/issues/8). [Trial rows](paired.csv) and [reproduction instructions](README.md#paired-x11-trials-on-two-realtime-profiles) accompany the [client integration](https://github.com/flagos-ai/FlagDive/commit/6f56d01). The client runs on macOS, the disposable desktop on Debian with Chromium and Mousepad, and the native candidate on two H100 GPUs. The input consists of actual X11 video through H.264/WebRTC at 10 Hz and prerecorded Mandarin at 16 kHz. Pi dispatches only model-originated tool events. No AX, OCR, DOM, transcript hints, decision model, M4, human intervention, audio replay or model reconnect.

Each task used five pairs. The guest shuffled the cities and generated codes once per pair. It then opened fresh windows and a fresh editor file for each arm. Material and WAV digests matched within each pair. The editor title contains the run-specific path. The table and editor positions stayed fixed. The arm order for each task was legacy first for 62, 63 and 65, Omni first for 64 and 66. The first two controls per task ran before their paired candidates. Both profiles use the same five tool definitions, guard, post-action observation, idle policy and external judge.

The candidate includes the local grammar patch, the post-audio schema, wait-for-result guidance and a different result protocol. The checkpoint on the control host was not verified. This is a whole-profile comparison. It cannot estimate the effect of constrained decoding alone.

- A native event may be premature, rejected or just a finish request. Count these separately. A follow-up is a non-finish call after sending the first local tool result. It can follow a refusal. This does not prove the model read the result.
- Continuous execution requires at least two physical inputs in one session. The copy task additionally needs an exact file on disk to pass. The pick task needs the requested row selected in the final screenshot. A finish call cannot satisfy either judge.
- Times in milliseconds are relative to the end of the injected WAV. Negative times are early proposals. Missing times are unobserved. First post measures input delivery, first change measures a later pixel difference, and end includes idle time or early termination. Only compare successful completion latency when both arms have successes.
- The client counts local submissions separately from server acknowledgments. The candidate does not send explicit item ACKs. Missing serials count gaps before or between native FC events using the candidate's zero-based call IDs. The client cannot tell what those numbers represented. Legacy uses opaque IDs.
- One unpaired environment failure occurred before the command ended. The guard masked the desktop because extra panel clients were present. The disposable guest panels were stopped for the comparison. The first scored candidate (copy62) emitted finish before any input and the file stayed empty. Its client then rejected the separate empty end unit. This failure stays in the totals. Later sessions accept exactly one terminal unit of zero duration at the expected media boundary. That change only affects drain.

### Copy and save

Neither arm delivered any physical input or wrote any bytes in five copy sessions. Two candidate sessions (64 and 66) and one control (62) supplied the exact unseen code as a type argument without first focusing the editor. The guard denied type. Instead of fixing focus, each proposed save, which the guard also denied. From local submission of the first negative result to the next action request took 849 and 742 ms for Omni and 3,805 ms for legacy. These are separate failures on different fixtures. Faster proposals did not yield successful continuation.

In the other three Omni copy sessions, the service reported a cancelled response, call serials skipped two values, and the next visible call was finish. Two of the three had also proposed clicking the editor 329 and 364 ms before the recording ended. The speech guard rejected both clicks. No input was queued for later. The [candidate server’s automatic interruption logic](https://github.com/sgl-project/sglang-omni/blob/b709d3a1515abbab37357a09f1ccf9c1a66d4654/sglang_omni/models/minicpm_o/session_adapters.py#L1709-L1725) can cancel an open response when it hears continued user speech. The observed gaps warrant checking generation, cancellation and delivery boundaries on the host. They do not prove the contents of any missing action.

### Results

| Measure | 51277 legacy | 51278 Omni |
|---|---:|---:|
| Trials with native calls including finish | 4/10 | 10/10 |
| Trials requesting a non-finish action | 4/10 | 9/10 |
| Trials with detected markup in transcript | 2/10 | 0/10 |
| Server invalid function calls | 0 | 0 |
| Trials with an early proposal blocked | 0/10 | 6/10 |
| Trials with a cancelled response | 0/10 | 7/10 |
| Trials with physical input | 3/10 | 1/10 |
| Copy trials with non-finish follow-up after local result | 1/5 | 2/5 |
| Copy trials with multiple physical inputs | 0/5 | 0/5 |
| Correct selection | 0/5 | 0/5 |
| Exact saved file | 0/5 | 0/5 |
| Finish despite incorrect final state | 0/10 | 4/10 |
| Acknowledged image slots | 2,440/2,440 | 1,910/1,910 |
| Decode FPS | 10.011 | 9.998 |
| Held slots / masked slots | 0 / 0 | 4 / 0 |
| M4 / planner requests | 0 / 0 | 0 / 0 |

The only pair with physical input in both arms was pick64. The first click was posted 1,701 ms after speech on legacy and 709 ms on Omni. Both clicks missed. The other two legacy clicks selected incorrect rows. Four Omni pick proposals arrived 463–464 ms before the end of speech. They were refused and no later click was proposed. The shorter candidate sessions include false finishes. No successful completion latency can be calculated.

Keep the two profiles separate for now. First instrument automatic cancellation and the point at which the next decision incorporates the prior result. Test fresh proposals after speech ends, explicit focus-denial feedback and independent completion checks. Do not replay early clicks or infer completion from the absence of a transport error.

## Follow-up on timing

This exploratory diagnostic is separate from the 20 trials above. Prepend 8,000 silent PCM16 samples to the 16 kHz mono WAV. The samples after the prefix were byte-identical to the original recording. This changes the end of speech relative to the one-second media unit and adds another five video slots before speech. No new task hint or second utterance was used. Repeat the five copy fixtures under both profiles. Omni ran first, starting with copy63, then 62 and 64–66. Legacy ran second in ascending order. This was a follow-up to a promising first observation using the same materials. It does not demonstrate a general advantage or justify adding a fixed delay in production.

[Follow-up trials](timing.csv) use the same event definitions. For overlapping calls, the result reference is the local output for the first native call. The paused field counts local refusals during a busy or stopping state, separately from input validation errors. The requested_finish field includes refused finish calls. The finish column is the accepted terminal decision. Disk success is measured by the external judge after the controller exits. A save timestamp is the dispatch of Ctrl+S, not the time bytes became durable.

In one additional selection probe on Omni, the same prefix shifted the first pick62 proposal from 463 ms before speech ended to 2,064 ms after. The click reached the OS at 2,255 ms but still missed. The model then requested finish. This single unpaired probe is outside both tables.

### Why correct type arguments were insufficient

With shifted timing Omni proposed the correct five-digit value in all five type calls. Only two reached the editor. The first two native calls were 10, 5 and 4 ms apart on the three failed files (62, 64 and 66). Pi was still handling the click. The controller did not queue a speculative switch or type behind it. This left the browser in front on 62 and 66, and an empty editor in front on 64. In 64 the later save chord did reach the empty editor. A reliable recovery must distinguish a refused action from a successful write before requesting or accepting save.

On 63 and 65, the model successfully posted the requested digits and Ctrl+S. The key dispatches were 4,164 and 3,161 ms after speech ended. In both cases finish arrived within four milliseconds of the save request, while that request was in flight. The controller refused finish. Both sessions later stopped on idle. The independent judge found exact files but neither session completed a verified finish. A robust solution needs bounded serialization, fresh focus and target checks, explicit negative feedback and a distinct final verification step. Never treat an old rejected write as a queued command.

| Extra 500 ms, copy only | Legacy | Omni |
|---|---:|---:|
| Native action proposal | 0/5 | 5/5 |
| Multiple physical inputs | 0/5 | 3/5 |
| Exact file | 0/5 | 2/5 |
| Exact file with accepted finish | 0/5 | 0/5 |
| First physical input after speech, median | No posts | 2.289 s |
| Image slots accepted | 1,350/1,350 | 1,470/1,470 |
| Decode FPS | 10.005 | 10.003 |
| M4 / planner requests | 0 / 0 | 0 / 0 |

No early call or server cancellation was observed in these ten runs. A transient guest window lookup error during setup of 65 recovered before media started. There was one reported RTP packet loss in Omni 62. No masked slots occurred. All ten sessions stopped on idle. There is no matched successful completion time comparison.
