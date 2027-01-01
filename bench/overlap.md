# Speaking and acting on the same Mac

[Per-trial timing and outcomes](overlap-trials.csv) · [Scoring](score_rtc.py) · [Voice fixtures](fixtures/spoken.json)

## Incremental action follow-up

Same Mac mini, native apps, fixed recordings, assisted profile, Pi runtime, 1000 ms units and 10 FPS. Skydive is the **historical** reference below. Each new row set uses the same three fresh documents in A2, B2, C3 order with no audio replay. No raw transcript, expected result or prior call is supplied to MiniCPM-o. M4 is off, and there is no separate decision model. The original Mac recognizer and two local Vision reads are still enabled. The table tool takes a row selected by the model and resolves the requested fields locally. Speech and file accuracy can disagree.

### Source review and changes

- [Valen stream](https://github.com/Valen-Team/Valen-Skydive/blob/8a688622415578dbceab9693b37a0c119ae222e1/src/planning-turn.mjs#L97-L150) checks candidates as they arrive and binds a stream to its owner. Here a complete native function call is the smallest executable unit. No partial JSON, text response or speech transcript is ever interpreted as an action. The [post-input observation loop](https://github.com/Valen-Team/Valen-Skydive/blob/8a688622415578dbceab9693b37a0c119ae222e1/src/session.mjs#L642-L689) is adapted for slow native calculator readback.
- [Freefall Live](https://github.com/walidboulanouar/freefall/blob/fa158a33c32015ba89e0bc81e23e38678ca09824/src/freefall/live/agent.py#L1349-L1407) preserves executed work and gates the remaining actions. [Its provider](https://github.com/walidboulanouar/freefall/blob/fa158a33c32015ba89e0bc81e23e38678ca09824/src/freefall/live/openai.py#L228-L237) requests another response after a tool result. Omni instead consumes receipts inside continuous media units. We wait for the consuming unit to close, with a post-result frame and no outstanding call, before nudging. Repeated foreground requests can trigger a single earlier reminder. The [Freefall repetition check](https://github.com/walidboulanouar/freefall/blob/fa158a33c32015ba89e0bc81e23e38678ca09824/src/freefall/brain/recover.py#L184-L188) is ported to bounded action keys.
- [Two small ports and licenses](../third_party/desktop-feedback/README.md) require no new package, model or service. One dependent call may wait at most 1.5 s. The executor verifies a fresh view and the previous effect before dispatch. A new response, a cancelled pending proposal or a different capture generation invalidates the dependency. Pre-end saves cannot queue. Transient failures and expired actions never authorize a local substitute write.
- The independent scorer now checks marker order using both application receipts and actual unit boundaries. It reports time from the last consumed receipt in a burst to the next model proposal, excluding post-save and terminal traffic. Same-unit gaps can be tiny. They do not establish how much inference took place after the receipt.

### Results in chronological order

Seconds from audio onset to source focus and from speech end to independently observed correct bytes. No write or a wrong value is a miss. No three-task mean for incomplete sets. A clean session requires a full drain and video within the age limits. A session can drain without achieving its task.

| Run | Revision | Mean first focus | A2 | B2 | C3 | Mean disk | Correct | Clean session |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Skydive | historical | 7.545 | 7.636 | 4.646 | 0.476 | 4.253 | 3/3 | — |
| g1 | 24b947a | 5.317 | 3.767 | 2.628 | 2.999 | 3.131 | 3/3 | 2/3 |
| g2 | 24b947a | 5.328 | 3.871 | 2.659 | 12.968 | 6.499 | 3/3 | 3/3 |
| s1 | 26954ca | 5.338 | 5.880 | miss | miss | — | 1/3 | 2/3 |
| r1 | eaefccf | 5.313 | 5.761 | 2.640 | miss | — | 2/3 | 3/3 |
| p1 | early cue experiment | 5.320 | 4.796 | miss | 7.884 | — | 2/3 | 3/3 |
| p2 | a4b3cbe | 5.318 | 5.797 | miss | 7.984 | — | 2/3 | 2/3 |
| h1 | 9013513 | 5.321 | 4.882 | 2.662 | miss | — | 2/3 | 2/3 |
| j1 | 9c50113 | 5.315 | 2.890 | 2.527 | miss | — | 2/3 | 3/3 |
| k1 | 1edbdb0 | 5.317 | 2.881 | 6.556 | 6.907 | 5.448 | 3/3 | 3/3 |
| k2 | 1edbdb0 | 5.311 | 6.766 | 10.553 | miss | — | 2/3 | 2/3 |
| l1 | e2f628b | 5.314 | 6.777 | 8.769 | 5.794 | 7.113 | 3/3 | 2/3 |
| l2 | e2f628b | 5.328 | 3.952 | 2.645 | 10.896 | 5.831 | 3/3 | 3/3 |

- s1 exposed two regressions. B2 lost the unresolved row conflict behind a no-op focus and a late request arrived during close. C3 verified the display while the user was speaking but made no save call.
- r1 kept the conflict visible on redundant focus and waited for failed attempts to drain. B2 self-corrected with no retry prompt. C3 still failed to save.
- p1 was an uncommitted timing experiment on eaefccf. It allowed the speech-end cue in the final audio unit even when there was no earlier model receipt. C3 finished, B2 did not. To reproduce the cue condition on a4b3cbe, omit the prior-receipt requirement only in the final PCM check. p2 required an earlier acknowledged action. B2 repeated its choice and the terminal drain timed out.
- h1 added explicit receipt semantics to the system instruction. B2 reached the correct file but still generated post-save proposals and timed out draining. C3 claimed completion with no write. j1 separates task progress from per-call outcomes and allows a matching focus request to join a local switch.

- On j1 C3 the model supplied the correct number twice without operating Calculator. The client refused both requests. On 1edbdb0 the receipt distinguishes a missing calculator operation from a mismatch with the observed display. k1 and k2 ran back to back without edits to code, configuration or prompts.

### Why 1edbdb0 missed a task

- Both B2 runs returned to TextEdit about two seconds **before** speech ended. Their first save requests came 3.860 s and 8.763 s **after** speech ended, initially selecting B1 and A1 respectively. No input was sent on conflict. After receiving the requested row label from the client, the model submitted B2. The request-to-request gaps were 1.894 s and 1.059 s. Measured from server consumption of the refusal, the next proposals arrived 921 ms and 0 ms later. The latter is a same-unit event and cannot establish a causal response to the receipt. Both files contain the verified value, once. The generated speech text still included other rows, even with a request to skip explanations.
- The first A2 switch was early in both runs. In k2 the client signaled the speech boundary within 17 ms, but a new focus call arrived at +4.185 s and the first save request at +6.034 s. Prompt delivery alone does not guarantee prompt action.
- k2 B2 spent about seven seconds generating narration after speech input had stopped. The old reminder logic waited for that response to finish. This was a client delay, even with explicit receipt support.
- On k1 C3 the model requested an actual calculation and the app verified the result at +3.282 s. On k2 C3 all 360 video slots arrived but the stream paused once for 98 ms. Five slots exceeded the 650 ms capture age limit (maximum 1026 ms). k2 C3 fails the media gate. Its source timing and relative events use nominal WAV duration, including the stall in elapsed wall time. A stale switch and a premature return failed, then Calculator focus was confirmed. The model sent a clear in one call and a complete expression in each of two later calls. The executor required both in one call and rejected all three. No key was pressed. All six receipts were consumed and the client timed out without a write. The scorer now reports stale slots as an incomplete trial while retaining the same age limits and other checks.
- The k sets had 5/6 correct files, 20/20 consumed calls, zero post-verification calls and no deferred operations released. The earlier g sets had 6/6 correct files, 28/30 consumed calls and eight calls after verified saves. Fewer redundant requests did not improve file accuracy.

### Split inputs and a bounded reminder on e2f628b

A clear can be a complete action on the disposable calculator. The client observes zero, checks a fresh view of the same capture generation and requires the next expression to be complete. The clear expires after 15 seconds. A standalone clear cannot authorize a write. The client does not concatenate partial digits or invent an expression. When the active response is producing speech, the client may use the one remaining reminder after three idle units. It still checks pending results, the closed unit, the latest frame, cancellation and in-flight work. Speech content is never executed.

In the CSV, `clean_drain` also requires valid media timing. For the paired baseline and all follow-ups, `first_save_rel` is the first save proposal relative to the nominal WAV end, even if refused. `receipt_to_proposal_ms` lists gaps in event order including user speech, excluding terminal traffic. `refused` counts unsuccessful tool responses including redundant requests after saving. `stale_slots` counts samples outside the existing age limits. `pause_ms` sums recorded transport recovery pauses. Empty timings mean no corresponding observation.

- l1 A2 joined a local switch after 491 ms and avoided another focus change. l1 B2 corrected a rejected B1 selection, wrote once and then generated **12 additional save requests**. All 12 were refused. Two refusal receipts remained unconsumed at timeout. The file passed and the session failed. Aggregate latency based on bytes omits this subsequent timeout.
- l1 C3 exercised the split path in a real run. The model's clear was read back as zero, the next request supplied the full expression, and a save request arrived during calculator readback. That request waited **113 ms**. It proceeded only after the native expression and display matched, before server consumption of the calculation receipt. The local effect and server acknowledgment are separate events. The file contained 2268 at +5.794 s. Generated speech text wrongly claimed a permissions failure after an early switch was denied. This is a feedback error even though the file passed.
- l2 A2 held the save for 88 ms while returning to the editor. l2 B2 rejected B1 and received the B2 proposal 37 ms after the rejection receipt. Both l runs corrected the selector before any typed text. The generated B2 speech in l2 still mentioned B1. In l2 C3 the expression followed consumption of the clear by 2.282 s. A dependent return to the editor waited 76 ms and the file reached disk at +10.896 s. Both C3 runs used actual clear and expression calls, both after speech ended. Early source focus was assisted in all six trials.

**Decision.** Keep this opt-in for evaluation. On e2f628b both consecutive sets saved the right bytes exactly once per file (6/6), with 5/6 clean sessions, 36/38 model calls acknowledged and no M4 traffic. Across the six trials there were 1430 accepted slots at 9.992–9.998 decoded FPS, 94 masked slots and 34 held samples. These counts are not independent screen changes. Five sessions with final RTP statistics reported 33 lost packets in total. l1 B2 has no final RTP loss report.

Mean first focus was 5.321 s from speech onset. Mean correct file latency was **6.472 s** after speech ended, 1.657 s slower than 24b947a and 2.219 s slower than historical Skydive. A2, B2 and C3 averaged 5.364, 5.707 and 8.345 s respectively. Four pending calls were safely released in 76–491 ms, but the time until the model proposed an effective action still dominated. There is no evidence of a net speedup. This small sample combines scheduling, feedback and tool changes and cannot isolate their effects. Next isolate model speech suppression and the transition after a committed write, with tool consumption and final file scoring kept separate.

## Results on 24b947a

Two consecutive sets ran with the same code and task order. This build limits repeated failures and can return a verified row label after a conflict. All three applications were native macOS apps. Neither a model response nor a driver receipt is a pass without the independent observer.

| System | Task | Source from start | Return from end | Correct disk from end | File correct |
| --- | --- | ---: | ---: | ---: | ---: |
| Skydive | A2 | 8.263 | +1.585 | +7.636 | 1 |
| Skydive | B2 | 8.812 | -3.552 | +4.646 | 1 |
| Skydive | C3 | 5.560 | -4.262 | +0.476 | 1 |
| g1 | A2 | 5.007 | +2.285 | +3.767 | 1 |
| g1 | B2 | 4.992 | -2.041 | +2.628 | 1 |
| g1 | C3 | 5.951 | -4.526 | +2.999 | 1 |
| g2 | A2 | 5.009 | +2.273 | +3.871 | 1 |
| g2 | B2 | 5.018 | -1.995 | +2.659 | 1 |
| g2 | C3 | 5.957 | +10.268 | +12.968 | 1 |

The final version reached the correct file in **6/6** attempts. Historical Skydive reached **3/3**. The mean first foreground transition was 5.322 s from audio onset versus 7.545 s historically. Local speech triggered 6/6 first switches. A staged editor return occurred in 3/6 sessions. These transitions measure user-visible progress, not the time at which the model independently located a control.

- g1 finished 3/3. Mean speech end to correct disk was 3.131 s.
- g2 finished 3/3. Mean speech end to correct disk was 6.499 s.

All 1320 video slots were acknowledged, including 97 masked slots and 36 held slots. Decoded rates ranged from 9.985 to 10.005 FPS. There were 4 reported lost RTP packets. The server consumed 28/30 model results. Clean media and tool drain occurred in 5/6 trials. File correctness and clean shutdown are distinct. M4 and additional planner requests were zero. The desktop was sampled continuously while the model processed one second per unit.

## Where the time went

Across the two sets, speech end to correct disk averaged **4.815 s** against **4.253 s** historically. The slower C3 accounts for most of the difference. The two sets are too small to establish parity or a speedup.

* A2 ended in RF391 both times. In g1 the spoken response misread the identifier even though the selected row and the independently verified file were correct. In g2 a pending action waited 1.053 s for the foreground check. Do not score speech accuracy from file accuracy.
* Both B2 trials initially selected B1. The host refused and reported B2 after checking the spoken row and the screen. The model then proposed B2 and TextEdit saved 青山-75 once per trial. In g1 the successful save was acknowledged but two subsequent refusals remained unconsumed at shutdown. In g2 the whole session drained.
* On g1 C3 the model requested calculator keys during speech. The calculator result was checked 4.712 s before speech ended. On g2 C3 the model requested the already visible calculator again after speech ended. Only after a reminder did it send the expression, about 7.08 s after speech ended. The result was checked at +8.301 s and reached disk at +12.968 s. The 10 FPS feed did not guarantee a timely next decision.

### Isolated B2 regression on 18d279d

After the two sets, a terminal receipt fix replaced the overlap profile's fixed settle deadline with an explicit check for consumed receipts, bounded at eight seconds from the execution result. A separate B2 run again rejected B1 and accepted a new B2 submission. Source switch took 5.002 s and correct disk followed speech end by 2.649 s. A post-save switch received `already_saved`. All four receipts drained, one write was observed, 200/200 video slots arrived and M4 stayed at zero. The spoken response still referred to a failed lookup. This single check did not reproduce the original two delayed receipts and does not replace g1 B2. A unit test covers the delayed and timeout paths.

## Development cohorts

All debugging sessions are separate from the final matched sets. Each label represents one run per task. An initial observer startup timeout occurred before any audio or session and is excluded. No run with delivered audio is replaced.

| CSV labels | Correct files | What changed and what failed |
| --- | ---: | --- |
| run1 | 0/3 | Local source focus, no Vision. The model saved a wrong identifier on A2. B2 and C3 never wrote. |
| assist1 | 1/3 | Vision and return staging. No Vision pair arrived during A2 and no save was requested. B2 requested the wrong row twice and the guard refused. C3 saved at +6.884 s. |
| assist2 | 3/3 | Source and speech-end markers with retained evidence. Mean +5.375 s to disk. A2 had to propose the transfer again because the editor transition was still being checked. This was a development run, not a replacement for later misses. |
| v1, v2 · 70acf44 | 2/3, 2/3 | One bounded dependent action. In v1 A2 the queue held a save request 104 ms and avoided a new model round. C3 calculated and returned early but no save followed. In v2 B2 was only spoken and C3 took +11.986 s. |
| m1, m2 · fb49362 | 1/3, 1/3 | Verified numeric memory and waiting for the response to end before the last reminder. C3 saved at +2.992 and +2.831 s. Both A2 trials used an apparent field value as a selector. One B2 never requested a save. The other proposed a conflicting row and verbally claimed success without an edit. No incorrect value reached disk in these six sessions. |
| f1, f2 · db1a989 | 1/3, 2/3 | Both A2 files were correct with Vision. B2 requested the wrong row in both runs. The second session produced 33 requests and ended with a late tool call during drain. No edit was posted. C3 returned early both times but saved only in f2. |

Each test uses the same small, previously seen materials. Settings, prompts and tool availability changed between cohorts. The intermediate results are diagnostic evidence only. No causality, general application success rate or deployment readiness follows from these trials.

## Conditions

The three synthetic Mandarin WAVs, image, initial editor text and host are unchanged. The historical Skydive trials (26.1222.1002638, 2026-12-30) used real-time playback through Oray virtual input on this Mac mini. We rechecked V02, V03 and the **first** V06 from their original observer records. Skydive was off during these new trials. The historical calculator observation established the initial display, expression and saved bytes but did not independently witness the clear key. This is a historical comparison with different audio paths, not a concurrent race or a live microphone test.

FlagDive used one original WAV per fresh session, no task transcript supplied to the model, microphone, speaker, audio replay, M4, extra action model or GUI locator. MiniCPM-o 5.5 used native duplex FC and 1000 ms units on the private 51278 service. A 10 FPS WebRTC track carried authorized app windows via ScreenCaptureKit and VideoToolbox to the gateway. Pi validated named tools. This is an opt-in voice benchmark profile for existing macOS applications, not an installed panel update or the Linux pixel-only benchmark.

- The Mac recognizer can initiate an unambiguous source switch. In assisted runs it can also stage a return to the editor after an explicit return instruction and retained evidence. These switches go through Pi and are counted separately from model decisions.
- The assisted profile offers a table transfer tool for the granted image. It resolves a model-selected row using on-device speech, two Vision samples and matching field names. Samples can represent the same unchanged screen. The model can misread individual values even when this tool obtains the right bytes. On conflict the new profile may return just a row label when local speech is stable and two Vision reads agree. A new, matching model call is required to write. Three identical refusals end the task. No grader answer is provided to the action path.
- The calculator accepts a complete model-selected expression on a dedicated calculator initialized to 7. Clear, expression and display are checked against the app. Only a subsequent matching model submission can save. No local arithmetic substitutes for the app.
- The editor remains write-locked through the utterance. One dependent proposal may wait up to 1.5 s behind a focus request. It needs the same owner, a confirmed target, a fresh frame and a new native front-window check. The host selects all, types once, checks the caret and text, issues Command-S and reopens the file for verification. The independent observer scores the requested value separately. Spoken promises and saved but incorrect values fail.
- The gateway allows only fixed, single-use prompts without caller text. A progress marker records that a source is visible. A separate marker after the last audio unit asks for another decision. Tool results must be consumed before reminders. No tool arguments are replayed.

## Reproduction

Use a clean Mac test account with screen recording, accessibility, local Mandarin speech recognition and a dedicated test calculator. Follow the [Mac setup](../docs/setup.md) and [Omni setup](../deploy/sglang-omni/README.md). Install the matching [RTC peer](../FlagDive/rtc/peer.py) beside the v4 gateway receiver as `peer-omni-mac-v1.py`. The other profiles still use their existing receivers. Set `CPM_KIT` to the absolute path of the local Desktop kit with its idle bridge running for independent counters.

```sh
bash scripts/build-media.sh
python3 bench/create_fixtures.py
mkdir -p bench/runs
mkdir -p experiments/runs
task=A2
source_dir=$(mktemp -d "$PWD/bench/runs/V02-A2-XXXXXXXX")
cp bench/fixtures/Orders.png "$source_dir/Orders.png"
run=$(mktemp -d "$PWD/experiments/runs/flow-$task-XXXXXXXX")
cp bench/fixtures/Bench.txt "$run/Bench.txt"
open -a Preview "$source_dir/Orders.png"
open -a TextEdit "$run/Bench.txt"
export FLAGDIVE_REALTIME=1 FLAGDIVE_RTC=1 FLAGDIVE_CAPTURE_HZ=10 FLAGDIVE_SEND_HZ=10
export FLAGDIVE_FLOW=1 FLAGDIVE_EARLY=1 FLAGDIVE_TABLE=1 FLAGDIVE_STATUS=0
node bench/voice-tools/solo.cjs "$task" "$run" "$PWD/.build/SurfaceRTC" "$source_dir/Orders.png" --run
python3 bench/score_rtc.py "$run"
```

Use V03 for B2 and V06 for C3. For C3, open Calculator at 7 in place of Preview, then open the fresh editor. Keep TextEdit frontmost at launch. Close only the saved fixture windows between trials. Omit `--run` to check the front window and permissions without sending images or actions. Audio regenerated on a different OS can have different timing. A stop file in the trial folder terminates the run.

## Reading the data

All times are seconds. `first_s` starts at speech onset. Columns ending in `_rel` are relative to the end of the original WAV. A negative value means speech was still in progress. The observer polls every 20 ms and reopens the file to detect atomic saves. It measures first correct bytes, not an fsync guarantee. The final bytes must also match. Blank means no measurement. Never average successful saves alone as the time for a complete set. No preflight is counted as an audio trial.
