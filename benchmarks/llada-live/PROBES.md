# Private loopback checks

These are runtime and delegation probes. They bypass WebRTC, the desktop
and Pi. No live microphone, playback, GUI action, receipt-driven action or
A/B/C/D task completion was measured. The only client input was synthesized
speech, silence and (MiniCPM-o only) a moving square. No task transcript or
answer was provided. The inference containers had no external route.
Requests to M4, Bison and GLiDE from these tests were zero. This is based
on client destinations and isolation, not cluster-wide counters.

## MiniCPM-o 5.5

The 54-file checkpoint passed its shared manifest. SGLang-Omni FC tests
passed 79/79 after adding Whisper and missing upstream test fixtures.
Initial launcher attempts failed on incompatible detached/removal flags
and a stopped container name. The first socket probe missed event IDs.
With IDs in place, the stock five-frame limit rejected ten. No failed
attempt was counted as an accepted session.

| Profile | Frames accepted / sent | PCM packets accepted / sent | Full units | Wall from stream start |
|---|---:|---:|---:|---:|
| 5 Hz, silence | 20/20 | 200/200 | 4 | 4,125 ms |
| 10 Hz, silence | 40/40 | 200/200 | 4 | 4,153 ms |
| 10 Hz, synthetic Mandarin greeting | 70/70 | 350/350 | 7 | 7,155 ms |

A zero-duration EOS event does not count as a full unit. The greeting
elicited three audio deltas. The 10 Hz config changed only the vision stack
limit. Cold startup times were 141.28 s and 111.23 s on the 5 Hz and 10 Hz
runs respectively. Cache warmth differed. A snapshot between trials showed
70,149 and 8,377 MiB allocated on the two H100s. It is not a peak measurement.

## Speech handoff only

A separate unscored pilot yielded one structured call. The following five
runs used fresh sessions and concurrent receipt timestamping in
`smoke.py --delegate /lab/voices/inputN.wav`. Files are the first turn of
`transfer-01` through `transfer-05`. The synthetic canvas contained no
lookup table. A single generic delegate tool was declared. The model was
asked to forward computer tasks. No executor received a call.

| Input | WAV ms | First audio packet ms | Closed call ms | Call minus WAV end ms | Wall ms |
|---|---:|---:|---:|---:|---:|
| 01 | 7623.50 | 8430 | 9389 | 1765.50 | 12166 |
| 02 | 7658.31 | 8429 | 9372 | 1713.69 | 12166 |
| 03 | 7658.31 | 8434 | 9395 | 1736.69 | 12161 |
| 04 | 7600.31 | 8432 | 9380 | 1779.69 | 12165 |
| 05 | 7658.31 | 8437 | 9399 | 1740.69 | 12162 |

Each session drained all 120 frames and 600 audio packets. All five emitted
one function call retaining the object, source, destination and identifier-only
constraint by manual inspection. Inputs 03 and 05 have identical WAV hashes.
Only four distinct utterances were observed. From the WAV end to the closed
call the median was 1,741 ms and nearest-rank P95 was 1,780 ms. The WAV end
includes trailing silence. Times use the client monotonic clock. These
numbers measure neither desktop action latency nor physical playback.
No comparative performance claim is supported.

## Native Live Thinker

The 51 pinned Live files passed the manifest checks (22,095,750,480 bytes).
On one idle H100, the official GUI preset and Bridge at `4b77a08` handled
the same WAVs through their 400 ms float32 socket. Live received no images,
no schema, no text hints and no action results. The GUI preset is muted.
The first startup failed during cuDNN prewarm. After isolating the mismatched
plugins, the server loaded 9,862 parameters and reported ready. Transformers
warned about the config type. The service accepted five fresh sessions.

| Input | Prefill + ready ms | Closed delegation ms | Delegation minus WAV end ms | Native sequence |
|---|---:|---:|---:|---:|
| 01 | 149 | 9748 | 2124.50 | 23 |
| 02 | 145 | 10134 | 2475.69 | 24 |
| 03 | 140 | 10134 | 2475.69 | 24 |
| 04 | 135 | 9735 | 2134.69 | 23 |
| 05 | 140 | 10134 | 2475.69 | 24 |

All 5/5 contained one closed goal preserving the item, source, destination
and value-only constraint. No parser errors were emitted. LiveWire agreed
with the upstream Bridge on all 150 chunks, including no-op chunks. End of
WAV to delegation was 2,476 ms at both median and nearest-rank P95. Native
step time across 150 chunks was 48.20 ms median and 133.19 ms P95. The
difference illustrates the cost of accumulating speech, interpreting it
and closing a goal across multiple turns of the decoder. An active session
snapshot showed 18,661 MiB, not peak usage.

The two services had different prompts, input cadence, handling of the first
audio packet (20 ms at time zero versus 400 ms after 400 ms) and modalities.
Neither ran desktop tools. No cross-application outcome, cancellation effect
or A/B advantage can be inferred. Node probes compared only the events
already emitted by Live. Repeated file 05 remains in both denominators.

Synthetic trace fingerprints for local verification

- MiniCPM-o probe SHA-256 `7b079d464d7834ea8a71328fa106b85b5aeb6e1f7b4ed6d1b03c4a1ce7adbedb`
- Live probe SHA-256 `b3f31337877efe8c55ec9675226062827525d28ec70643a28e2c92b474860525`

## Live Thinker and Talker with overlapping speech

[Per-run evidence](overlap.csv) comes from the pinned HF Web server,
default conversational prompt and preview-only delegation. The unmodified
service received prerecorded Chinese. Output went to a sample-clock sink,
not a speaker. Both models fit on one H100. A snapshot during the run
showed 29,277 MiB. The client verified PCM samples, acknowledged virtual
playback, and injected a second WAV 250 ms into playout. All ten sessions
had audio covering the second onset. All 550 input chunks had decisions.

| Second turn | Active queue clears | Onset to clear P50 / P95 | New audio after clear | At least one closed goal |
|---|---:|---:|---:|---:|
| Acknowledgement | 3/5 | 826.58 / 828.07 ms (3) | 3/3 | 2/5 |
| Stop speaking and continue work | 5/5 | 830.21 / 1186.03 ms (5) | 5/5 | 2/5 |

All observed clears were `model_listen` transitions. Clear times exclude
the early idle transition and are relative to WAV onset, including leading
silence. New packets used a later epoch. No late old-epoch packets were
observed. Resumed output fails a strict stay-silent condition in 5/5 stop
trials. Three acknowledgements interrupted queued audio. No evidence
establishes interruption of an actual GUI task, as none was executed.

In stop trial 1 a correct first handoff was followed by an unsolicited
reordering of the four values after a speech-only instruction. Trial 5
preserved the order. The other three stop trials emitted no goal.
Acknowledgement trial 5 omitted the one-value-per-line requirement.
Never treat a fresh sequence number alone as authorization to revise.

The conversational prompt, preview policy and synthesized overlap differ
from the earlier GUI-preset handoff probe. The two sets cannot be pooled.
The optional local hold was evaluated separately with simulated semantics
and Pi sandbox tests, never as part of the above model scores.
The overlap log SHA-256 is
`26b436fac292665b8e6475362adc6f218160b63cbfec6ec5231c4590d8ffcda1`.

## Agent-Venus-35BA3B isolated image probe

All 163 Agent-Venus files (113,676,557,420 bytes) and 51 Live files were
verified from ModelScope against the pinned manifest. Together with the
[separate Realtime-Venus probe](REALTIME.md) the lab staged 299 files.

The first server launch stalled during attempted FlashInfer downloads
with external networking disabled. We stopped that private instance and
selected local Triton GDN and MoE, eager execution and no kernel downloads.
The second launch served requests but rejected 5/5 with HTTP 400 before
inference. The Qwen4 renderer requires native chat encoding. One extra
diagnostic reproduction returned the same error. The omitted upstream
`--trust-remote-code` option was restored after checking the pinned
tokenizer and encoder in isolation. Warmup then succeeded. Keep the
checkpoint mounted read-only and inference networking disabled.

The [per-request traces](venus.csv) distinguish these failures from the
subsequent five valid proposals. We used vLLM 0.36.0, the official
19-tool OSWorld contract, a text request and the seeded synthetic
images from `targets.py`. This local configuration used TP=2 on two
previously idle H100s. The example launcher uses TP=1. The vLLM process
reported 158.82 s engine initialization. A sample including the KV cache
was 78,467 MiB per GPU. No monetary rate was available.

On retry, all five first proposals were Click calls inside the target,
including an independent check after rescaling to 960×600. Three responses
contained three calls. Only the first in each response was assessed. No
action was executed. Non-streaming request P50 was 5,418 ms and P95
7,646 ms (nearest rank). Timings include the full response. They do not
measure time to first token or time to a visible click. The five layouts
span only three grid cells. The Live and Agent-Venus probes were separate.
There was no joint C desktop trial.

The failed set SHA-256 was
`1239d42643de81e084d775169ec0033356b83b41cb07717f7f7d471dc0e489d3`.
The retry set SHA-256 was
`b6e74094285c5912131fa311d1a1bbf1100e6277e2213b9c807f37862a54d835`.
All three experimental GPU slots were observed idle after shutdown.
