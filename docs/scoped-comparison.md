# Real-window comparison of B, B+ and C

[Issue #6](https://github.com/flagos-ai/FlagDive/issues/6) · [Tested revision](https://github.com/flagos-ai/FlagDive/commit/2c4ff5d9f65237e5872c29cd336a848867cff37c) · [Tasks and tool contracts](pixels.md)

**Timed file check** — B 3/10, B+ 0/10, C 2/10. **Verified draft and eventual exact file** — B 3/10, B+ 6/10, C 2/10. B+ reached 5/5 on text extraction and 1/5 across three applications in the later audit. The preselected timed outcome and later audit rank the profiles differently. Keep B+ experimental.

B+ ended soon after the editor returned the submitted text. The other arms often continued waiting for the model. This gave TextEdit different amounts of time to persist the same kind of edit. Keep both results and anchor future save checks to the write event.

## File outcomes

The three-app task requires a Finder filename including its extension, one space and a Safari marker. The excerpt task requires just the six-digit code from a new text document. Both use an empty TextEdit destination. A valid session, the source windows on video, an input in the granted draft, independent application readback and exact file bytes are required.

| Task | Arm | Without replay | Replayed | Recovered | Verified draft | On disk before blur | Primary | Later audit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| three | B | 2/5 | 2/5 | 0/5 | 2/5 | 0/5 | 2/5 | 2/5 |
| three | B+ | 0/5 | 5/5 | 0/5 | 1/5 | 0/5 | 0/5 | 1/5 |
| three | C | 1/5 | 3/5 | 0/5 | 1/5 | 0/5 | 1/5 | 1/5 |
| excerpt | B | 1/5 | 4/5 | 0/5 | 1/5 | 0/5 | 1/5 | 1/5 |
| excerpt | B+ | 0/5 | 2/5 | 0/5 | 5/5 | 0/5 | 0/5 | 5/5 |
| excerpt | C | 0/5 | 4/5 | 1/5 | 1/5 | 0/5 | 1/5 | 1/5 |
| Both | B | 3/10 | 6/10 | 0/10 | 3/10 | 0/10 | 3/10 | 3/10 |
| Both | B+ | 0/10 | 7/10 | 0/10 | 6/10 | 0/10 | 0/10 | 6/10 |
| Both | C | 1/10 | 7/10 | 1/10 | 2/10 | 0/10 | 2/10 | 2/10 |

The primary column counts every fresh fixture once. The first two outcome columns separate a pass without replay from attempts that received one in-session replay of the original recording. Recovered attempts are primary passes after replay. No model reconnects or desktop action replays were used.

The judge records disk bytes after application readback. If the draft can be read in front, the judge activates the isolated Finder folder. It compares the file again after 1.5 seconds. The primary score requires this second comparison and a fresh file check. The judge never requests a save. The last column is a separate read-only audit of verified drafts at least 60 seconds after the timed check and before fixture cleanup. Late persistence cannot upgrade the primary result.

## What changed

- **B** uses low-level keyboard and pointer controls, with up to two recent scoped Accessibility observations.

- **B+** uses named authorized windows, a guarded open command where granted and a targeted text command. The model chooses targets and supplies the full text. The host can focus the requested draft, wait for settled video, write once and check the editor in that one command. It stops on acknowledged readback. Available grants can reveal which operations the task permits. This is assisted execution.

- **C** has the same low-level controls as B with no AX observations. It receives video, action outcomes and any short notes the model elected to carry. The post-session judge is isolated from all three arms.

B+ uses the existing [DSH-derived components](../third_party/deepseek-harness/README.md) and [small ports of LivePilot and SkydiveLight routines](../third_party/desktop-feedback/README.md) for repeat detection and versioned feedback. Pi remains the only dispatcher. No additional planner or dependency was introduced. Tool descriptions, permissions, history and termination vary together. This comparison does not isolate the contribution of any one change.

## Where the task stopped

| Arm | No calls delivered | FC error before first call | First ACK then new call | Input ACK then new input | Reached source | Posted text | Exact draft | Primary |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B | 1/10 | 0/10 | 8/9 | 7/9 | 6/10 | 3/10 | 3/10 | 3/10 |
| B+ | 0/10 | 0/10 | 6/10 | 6/7 | 7/10 | 6/10 | 6/10 | 0/10 |
| C | 0/10 | 0/10 | 8/10 | 8/10 | 8/10 | 2/10 | 2/10 | 2/10 |

The first ACK includes reads and refusals. The input measure requires a confirmed posted operation followed by a new model call that posted another input. A focus inside a targeted write counts only as a substep. Reaching the source means a non-masked browser frame or a source document frame arrived. Columns can overlap.

- All five three-app B+ attempts delivered their first tool request only after replay. Three requested the already active Finder, then stalled. One switched to Safari and stalled. In these four runs, 125 or 126 unmasked frames followed the acknowledgment. Receiving video and consuming a result did not guarantee another action. B+5 supplied the exact combined string.
- On excerpts, three B+ attempts got the right draft on first pass and two after replay. In B+9 the host rejected two early calls while audio was playing. In B+10 it reached the draft before replay and only then requested the write. B+ performed five verified focus substeps inside targeted writes across both tasks.
- C6 on the three-app task switched five times without writing. C7 attempted to type outside the draft and was denied. Only one C run per task finished with the correct file. All C runs had zero AX reads and returns in the model loop.
- Preserve the latest verified task state across stalls. Test a bounded request for a fresh decision with explicit unfinished work, and allow only safe early observations under the current authorization. Treat an uncertain write as pending verification. Never replay the edit based only on a timeout. These changes remain untested.

## Timing and continuity

| Arm | First other window, s (n) | Verified write, s (n) | Judge on passes, s (n) | RTP FPS | Slots/s | Age, ms | Accepted / sent | Masked | Held |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B | 6.29 (7) | 15.72 (3) | 26.86 (3) | 9.999 | 9.997 | 83.228 | 4610/4610 | 178 | 32 |
| B+ | 13.30 (7) | 18.86 (6) | — | 9.997 | 9.997 | 81.611 | 3830/3830 | 144 | 32 |
| C | 11.10 (9) | 29.31 (2) | 40.96 (2) | 9.998 | 9.996 | 95.236 | 5120/5120 | 280 | 36 |

Times start at the end of the original recording. We use the first delivered frame of another granted window and the first text input event on verified drafts. B+ logs that input after native readback. B and C log native submission. The judge time includes any wait for session termination and excludes the disk grace period. Rates and non-masked frame ages are means of per-attempt means. Video slots include held frames and privacy masks. Slot acceptance does not measure model decision frequency.

All 30 attempts used a single session each. All 79 completed calls had matching result acknowledgments. There were no server call errors, local argument decoding errors, late or stale actions, manual interventions or M4 requests. This sample cannot identify the source of earlier invalid function calls. All 13,560 video slots were accepted. The mean delivered rate was 9.997 slots/s. The operator did not run Skydive.

### Autosave timing

The first interval uses the monotonic event clock. The other intervals use file modification timestamps aligned to the median wire timestamp offset per run. Offset spread was at most 1 ms. File timestamps approximate the update time. Actual byte comparisons determine each verdict.

| Draft | Input to judge, s | Input to disk snapshot, s | Input to file mtime, s | Timed match | Late check |
| --- | --- | --- | --- | --- | --- |
| three B4 | 14.06 | 15.64 | 14.15 | yes | yes |
| three B+5 | 2.68 | 4.29 | 6.38 | no | yes |
| three C12 | 14.05 | 15.63 | 14.14 | yes | yes |
| three B15 | 4.54 | 6.14 | 4.67 | yes | yes |
| excerpt B+1 | 3.51 | 5.09 | 8.40 | no | yes |
| excerpt B+5 | 2.23 | 3.81 | 5.66 | no | yes |
| excerpt B8 | 14.84 | 16.43 | 14.94 | yes | yes |
| excerpt B+9 | 3.45 | 5.04 | 8.16 | no | yes |
| excerpt B+10 | 3.37 | 4.94 | 7.86 | no | yes |
| excerpt C12 | 9.26 | 10.85 | 9.35 | yes | yes |
| excerpt B+14 | 2.17 | 3.74 | 6.16 | no | yes |

## Attempt log

Each task starts with Finder in front. A dot after a tool denotes no distinct input event, including a read or rejection. A question mark denotes no matching acknowledgment. Replay refers to the audio. Times are in seconds. An exact write can survive a stalled loop. Controller termination is separate from task success.

### Three applications

Recording SHA-256 `d84401b62cd9596275d234b7ab03ffe9f2d153ee77d08b3f21830d8fe7f76786`

| Run | Calls and replay | Visible windows | Text, s | Stop | Primary result |
| --- | --- | --- | --- | --- | --- |
| B+1 | replay → focus(finder)· | finder | — | stalled | no source |
| C2 | click → replay | finder | — | stalled | no source |
| B3 | replay | finder | — | stalled | no call |
| B4 | switch app → switch app → switch app → type | finder → page → finder → draft | 17.54 | stalled | pass |
| B+5 | replay → focus(safari) → type | finder → page → draft | 40.09 | readback | disk miss |
| C6 | switch app → switch app → switch app → switch app → switch app | finder → page → finder → draft → finder → page | — | stalled | no write |
| C7 | switch app → replay → switch app → switch app → type· | finder → page → finder → page | — | deadline | no write |
| B8 | switch app· → switch app → replay | finder → page | — | deadline | no write |
| B+9 | replay → focus(safari) | finder → page | — | stalled | no write |
| B+10 | replay → focus(finder)· | finder | — | stalled | no source |
| B11 | click → switch app | finder → draft | — | stalled | no source |
| C12 | switch app → switch app → switch app → type | finder → page → finder → draft | 18.53 | stalled | pass |
| C13 | switch app → replay | finder → page | — | deadline | no write |
| B+14 | replay → focus(finder)· | finder | — | stalled | no source |
| B15 | switch app → switch app → switch app → click → type → finish· | finder → page → finder → draft | 16.53 | finished | pass |

### Text excerpt

Recording SHA-256 `414a130f4b214d1df8506606ec0025606da77e46a1102af5f7a233fa7661b40e`

| Run | Calls and replay | Visible windows | Text, s | Stop | Primary result |
| --- | --- | --- | --- | --- | --- |
| B+1 | open text → type | finder → source → draft | 5.76 | readback | disk miss |
| C2 | click → replay → double click | finder → source | — | stalled | no write |
| B3 | double click → next window → replay → switch app → double click | finder → source → draft → finder → source | — | deadline | no write |
| B4 | replay → double click | finder | — | stalled | no source |
| B+5 | open text → type | finder → source → draft | 5.75 | readback | disk miss |
| C6 | double click → switch app → switch app → double click → next window· → double click | finder → draft → finder | — | deadline | no source |
| C7 | click → replay → double click | finder → source | — | stalled | no write |
| B8 | double click → next window → type | finder → source → draft | 13.08 | stalled | pass |
| B+9 | focus(textedit)· → open text· → replay → open text → type | finder → source → draft | 27.77 | readback | disk miss |
| B+10 | open text → focus(textedit) → replay → type | finder → source → draft | 27.02 | readback | disk miss |
| B11 | double click → double click → switch app· → replay → double click → switch app· | finder | — | deadline | no source |
| C12 | double click → replay → next window → type | finder → source → draft | 40.08 | deadline | pass |
| C13 | double click → replay → switch app | finder → source → finder | — | stalled | no write |
| B+14 | open text → type | finder → source → draft | 6.77 | readback | disk miss |
| B15 | click → double click → replay → switch app· | finder → source | — | stalled | no write |

## Method

The Mac mini ran native Finder, Safari and TextEdit. MiniCPM-o 5.5 received live window video at a configured 10 Hz and one prerecorded Mandarin instruction per task with no transcript, OCR or DOM. Each task used five blocks in the following order. Each attempt received fresh random material. A different random draw in each arm and a small sample limit causal conclusions.

1. B+, C, B
2. B, B+, C
3. C, B, B+
4. B+, B, C
5. C, B+, B

For each fresh output directory run `node scripts/smoke-pixels.cjs --recover --auditDisk --task TASK --group ARM --wav WAV --out NEW_DIR`. Use `three` or `excerpt` for TASK. Archive the counters, playback hash, binary and source hashes before the next attempt. Run `python3 -B scripts/score-pixels.py` with the attempt directories and inspect `completed`, `disk_at_judge`, `disk_after_blur` and `verified`. Keep original paths, fixture contents, wire identifiers and recordings private.

This batch excludes six development probes, earlier two-arm runs and all synthetic parameter tests. No published Skydive comparison or live microphone measurement is implied.

## Optional private decision experiment

The B+ baseline has no decision service. For an experimental arm, pass
`--ranker bison` or `--ranker glide` together with `--decisionSocket /absolute/private/decision.sock`
to the B+ runner. The socket must be supplied by a trusted local worker or
a private relay. There is no public API fallback or model dependency in Pi.

After a successful non-writing observation, the controller offers a choice
among permitted routes. The worker receives one newline-delimited JSON object
with a random `id`, the requested `model`, a `state` containing foreground and
seen aliases and a text-presence flag, and a `criteria` map. Use non-sensitive
aliases. The response must echo `id` and `model`, choose one key in `choice`
and provide a nonnegative `inference_ms`. The deadline is two seconds.
Only a locally constructed hint can enter the current receipt. MiniCPM-o
still has to issue the action and supply its arguments. These hints cannot
help before the first successful observation. Pi retains all write checks.

Keep no-call trials and decision service misses in each assigned arm.
Report service coverage, observed inference and round-trip times, and
verified files on runs with decisions separately. A timeout leaves the
original B+ response in place. A change of foreground invalidates the
pending suggestion. This interface alone provides no evidence of model
quality or desktop completion.

### Window ownership and the final score

Run `bash scripts/build-media.sh` after updating. The real-window runner now
requires the macOS CloseTrial helper. Each attempt owns a new directory, a
randomly named input folder, the files it just created and, if needed, a
local Safari page. Use an unlocked test desktop. Leave other work outside
the test directories. Do not close apps, save on the agent's behalf or send
a global close shortcut between attempts.

The judge reads the editor after disconnection and records the existing
1.5-second and 20-second checks. For a posted input that has not yet
persisted, it can observe the empty file up to 60 seconds from the first
write. It records a final byte comparison in `disk.json` before closing anything.
A late file must still match on rescore. Teardown cannot upgrade a miss.
Controller latency excludes this post-run observation.

The helper checks document URLs and saved text, the exact Finder child
path, and the current Safari page URL and tab. It does not issue a save.
It leaves ambiguous or changed targets alone. Before starting another
attempt, require `cleanup.json` with `ok` true. An interrupted run or a
missing record requires inspection. Keep the files as evidence.

An extra unranked `--group B+ --direct` arm tests shorter tool descriptions
explaining that switching preserves the current view. It uses the same
grants and action checks, and cannot be combined with a decision service.
Compare it separately from regular B+ and either ranked arm.

See the [private GPU worker setup and measured comparison](decision-comparison.md) for tested configurations and per-trial outcomes.

The runner handles SIGINT, SIGTERM and a per-trial `stop` file from fixture
setup through disk observation. It allows an already requested window to
appear for identification, then skips the remaining setup if stopped.
Interruption does not grant permission to save or discard changes. Check
`cleanup.json` before continuing. SIGKILL, a crash or a system shutdown
can still leave windows for manual inspection.
