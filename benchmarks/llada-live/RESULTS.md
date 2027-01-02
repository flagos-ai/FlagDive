# Offline admission and task-state replay

[Individual attempts](trials.csv) · [Scope and reproduction](README.md)

Two **simulated** policies used the same 30 generated materials. Each trial
had a fresh file-backed document. We supplied intent labels and proposals
and ran actual PCM through SpeechGate, Pi validation, local file writes and
separate file rereads. A simulated speaking flag drove overlap triggers.
No model, real browser, GUI, microphone, speaker or accelerator participated.
The file transfer fixture uses a JSON table. It cannot establish cross-app
performance. Trigger ordering is logical, with no wall-clock playback delays.

- Eager pauses and clears on VAD. Its continuation requires readback.
- Held blocks new writes on VAD and waits for a decision. The replay supplies
  that decision exactly at the end of the recorded file.
- Both policies use the same task adapter. Neither is a run of model group
  A or B. The intended difference is when a queue is cleared. The listener
  has no classifier in this test.

| Scenario | Eager passed | Held passed | Check |
| --- | ---: | ---: | --- |
| Acknowledgement | 0/5 | 5/5 | Preserve playback and finish rows |
| Stop speaking, continue writing | 5/5 | 5/5 | Clear once active and suppress final speech |
| Two local corrections | 5/5 | 5/5 | Retain untouched rows and finish after second change |
| Cancel | 5/5 | 5/5 | Only the first row survives |
| Table transfer | 5/5 | 5/5 | Exact value in the sandbox file |
| Pause and resume | 5/5 | 5/5 | Read back and complete once |
| First attempt, no retry | 25/30 | 30/30 | File and specified control outcome |

All 60 files matched. The five eager failures were playback clears during
acknowledgement, even with correct files. All 35 follow-ups triggered in
each arm. Both arms temporarily held the writer for all five acknowledgements.
The held arm eliminated erroneous **clears** in this simulation. It still
held the writer and the experiment cannot establish perceptual continuity.
Passed interruption controls check that a clear occurred, with no time limit.

| Counter or PCM clock | Eager | Held |
| --- | ---: | ---: |
| Pi dispatches / committed writes | 100 / 100 | 100 / 100 |
| Held or retired proposals refused / tested | 60 / 60 | 50 / 50 |
| Writes from those probes | 0 | 0 |
| VAD admission hold from follow-up WAV start, P50 / P95 (35) | 60 / 80 ms | 60 / 80 ms |
| Clear from stop-speech WAV start, P50 / P95 (5) | 40 / 60 ms | 2,885.25 / 3,152.25 ms |

Attempt counts differ because eager invalidates the previous revision on
every initial interruption. The harness tests one denied admission while
held and another after a revision change. The VAD measure includes leading
silence. The held clear time is determined by file duration. These numbers
are event positions, not acoustic or inference latencies. There is no evidence
of faster spoken interruption. A real trial should test an incremental
semantic decision and reversible attenuation before considering deployment.

## Evidence boundary

The 65 local Mandarin WAVs contain 373.49775 s of 16 kHz mono PCM16. The
manifest SHA-256 was
`764b522ea615b4976683128221129b381e5cadd53f118faa26693c0ae31b97be`.
Repeated JSON output matched byte for byte, SHA-256
`a84bd5e67a7bb14911a497b6e0383af369a706f049b3527608930e2c4c476d48`.
The replay process recorded zero connection attempts on the instrumented
network paths. It invoked no providers, including MiniMax M4, Bison or GLiDE.
This scope excludes activity in unrelated processes and package installation.

Real A, B, C and D desktop trials remain pending. Later isolated
[GPU probes](PROBES.md) and [Realtime-Venus trials](REALTIME.md) measured
speech, delegation, prefill lag and memory independently. First audible
response, first visible action, physical stop, semantic revision and
continuation latency, billing and real application success remain
unmeasured. No end-to-end gain is claimed.
