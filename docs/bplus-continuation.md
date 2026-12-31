# Continuation after speech and tool receipts

[Per-attempt evidence](../bench/next-action/continuation.csv) · [Complex task selection](complex-benchmarks.md) · [Issue 6](https://github.com/flagos-ai/FlagDive/issues/6)

## Paired task blocks

We alternated the original unranked B+ implementation (`7ca03a3`, base) and the first revision (`3721141`, revised) on the same Mac mini. For each task the five block orders were AB, BA, AB, BA and AB. Each run used its own randomized material. Both builds allowed one replay of the original PCM in the same session after more than 12 idle units, under the same unchanged-window, no-write and no-pending-action checks. The independent judge required correct editor contents and matching file bytes both before window cleanup and on rescore.

| Build | Three apps before replay | Excerpt before replay | Total before replay | Replays | Final exact files | Correct input within 10 s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Base | 4/5 | 3/5 | 7/10 | 3 | 10/10 | 6/10 |
| Revised | 4/5 | 5/5 | 9/10 | 0 | 9/10 | 8/10 |

| Successful trials | First changed window | Posted text | Median posted text | Independent draft check | File observed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Base, all 10 including replay | 9.84 s | 15.41 s | 9.16 s | 19.20 s | 49.39 s |
| Revised, all 9 | 3.25 s | 6.49 s | 5.91 s | 10.06 s | 40.26 s |

Times start at the end of the original utterance. Columns are means except the marked median. On **first-pass successes only**, mean time to type was 8.55 s (7 base) versus 6.49 s (9 revised). Much of the difference in the all-success means came from three slow replay recoveries. A timeout or incomplete stream remains a failed trial and contributes no fictitious zero latency. The time-bounded success count includes all attempts in its denominator.

### What stalled

- Base three-app trial 1 read the active Finder window and made no subsequent call until replay. In revised trial 1 a comparable read was followed by a new call after 4.00 s and a write call after the next acknowledgement.
- Base excerpt trials 2 and 4 received rejection acknowledgements during speech. Neither made a new call until replay. These failures can be missed by counting just the second tool request, which itself can be refused.
- The revised build asked the model to call the next tool after a read, narrowed the suggested alternatives to unread sources and highlighted permitted destinations when no unread suggestions remained. The model still chose each action and wrote all arguments. This build also held one refusal for up to eight seconds to return it at utterance end, keeping only the call ID and window identity. It never replayed the old action.
- In revised three-app trial 3 an early read prompted more calls while the recording was playing. The model requested three switches. The last rejection was pending when the endpoint returned `invalid_function_call` before speech ended. There was no desktop submission. We cannot attribute the server error to the model, parser or delayed receipt alone. No successful trial in that comparison exercised the delayed refusal. Prompt wording, suggestions and scheduling changed together.

## Separate confirmation with audio replay disabled

The follow-up (`974bb3f`, guard) keeps the stream running, uses a listening-specific result when an early read ends during speech and limits the pending refusal to the final second. A mismatched foreground or epoch at release ends the turn. An aborted turn cannot issue a delayed prompt. Only a fresh model call may reach the Pi executor.

With replay disabled, **7/10** tasks passed (3/5 three-app, 4/5 excerpt). On these seven successes the means were 2.94 s to a changed window, 6.37 s to type, 9.92 s to independent draft verification and 40.08 s to observe the file. All seven posted the correct text within 10 seconds. Three-app trials 1 and 2 and excerpt trial 1 produced spoken intentions with **zero tool calls**. There was no tool result to recover from. All ten acknowledged observations across the seven other trials had a subsequent call. No trial in this block elicited an early action. Listening and deferral branches have simulated regression coverage, but a successful deferred refusal followed by a fresh action remains unproven on the live service.

The confirmation ran later, with a different build and recovery setting. It cannot establish a causal effect of disabling replay or a durable first-pass improvement. The pre-replay behavior of the guard build changed only after an early request. All three no-call misses occurred before any such change could run.

The base, revised and guard builds accepted 2,720/2,720, 1,682/1,683 and 1,980/1,980 video slots respectively at approximately 10 Hz. The incomplete slot was in the aborted server run. Across 30 attempts the M4 delta, decision requests, stale submissions and remaining test windows were all zero. No successful file passed the 20-second persistence check after typing. TextEdit autosave delayed the observed file. The judge never pressed Save.

## Interpretation and reproduction

The two recordings ask for a filename plus a Safari marker in TextEdit, or a six-digit code extracted from a text file. The macOS runner grants scoped Accessibility access and filtered 10 Hz SCStream video via H.264 and WebRTC to MiniCPM-o 5.5. No transcript, additional decision model, M4, task-specific planner or live microphone was used. A read can target the active window during speech. Desktop input is blocked during playback. A recording supplies a known end boundary. These measurements do not test microphone endpoint detection or general GUI control.

Follow [the fixture instructions](scoped-comparison.md) with `--group B+ --auditDisk`. Pass `--recover` for the two interleaved builds. Omit it for the guard confirmation. Use the same WAV per task and a new output directory each time. Check `cleanup.json` between trials. The WAV files, actual fixture contents, local paths and session IDs stay private. The scorer's historical `first_pass` uses the early persistence check. For this comparison use `first_pass_final_file` and `recovered_final_file` with the pre-close evidence and M4 counters present.

The CSV reports time in milliseconds. It separates observation receipts from rejections. The first-turn delay list stops at the first replay, with a missing next call marked as `miss`. A fresh tool request may itself be refused. The post metric additionally requires an actual subsequent native submission. Masked frames count as transport slots only. Small repeated samples and different random draws do not establish reliability on new tasks.
