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
