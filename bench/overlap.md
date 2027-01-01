# Speaking and acting on the same Mac

[Per-trial timing and outcomes](overlap-trials.csv) · [Scoring](score_rtc.py) · [Voice fixtures](fixtures/spoken.json)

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
