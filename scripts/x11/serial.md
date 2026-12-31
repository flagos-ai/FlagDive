# Serial execution and independent completion checks on 51278

[Change 0877275](https://github.com/flagos-ai/FlagDive/commit/0877275) adds a bounded queue to the video-only X11 Omni profile. A proposal can arrive while Pi observes its predecessor. When the predecessor settles, the dispatcher checks that the action still applies. A failed predecessor invalidates the queue. The desktop guard can still refuse the action. The queue cannot defer early speech proposals until the command ends.

[Trial data](serial.csv) · [Setup and grading](README.md#scheduling-and-grading-native-omni-trials) · [Previous paired trials](paired.md)

## Procedure

The ten main trials reused the same shuffled material and the same two Mandarin recordings as the earlier [Omni arm](paired.csv). Each pair used a fresh Chromium window on a disposable Debian X11 desktop. The copy task also used a fresh Mousepad document. The window title includes a different file path on each run. Pi received native MiniCPM-o 5.5 proposals. The model received real desktop video at 10 Hz and audio, with no transcript hint, AX, OCR, DOM, answer feedback, replay, reconnection or human input. M4 and the auxiliary planner were off. Only the external judge read the final pixels or file.

Both recordings end near a one-second boundary. The new default added 500 ms of silence before each WAV. A separate control repeated the five copy sessions on the new code with `FLAGDIVE_X11_CLOCK=original`. The older [shifted copy control](timing.csv) used the same offset with the old dispatcher. The four copy conditions are sequential runs on fixed fixtures, with one attempt per condition and fixture. The small sample, run order and model variation limit causal attribution. There was no live microphone test.

## Real desktop outcomes

| 51278 condition | Physical input | Multiple inputs on copy | Correct file | Correct row | Exact total |
|---|---:|---:|---:|---:|---:|
| Previous, original clock | 1/10 | 0/5 | 0/5 | 0/5 | 0/10 |
| Serial, adjusted clock | 10/10 | 4/5 | 4/5 | 0/5 | 4/10 |

In the ten new trials there were 33 native calls, zero early rejections, zero observed response cancellations, zero invalid calls and zero detected tool markup leaks. The previous original clock had early rejections in six trials and cancellations in seven. All five queued proposals resumed after 74–654 ms. In copy62 the model proposed typing just 5 ms after a click. In copy66 the finish request came 4 ms after save and waited 484 ms for its predecessor. These are local ordering measurements. The service did not explicitly acknowledge result items.

The main arm decoded at 10.002 FPS, with 2,050/2,052 submitted slots accepted, eight held slots and no masks. All ten attempts count, including the interrupted stream.

## Completion evidence

- The guest judge found four correct files. Three had matching action observations and a clean session. Two also had a model-initiated finish that passed independent verification (copy65 and copy66).
- Copy62 saved correctly but went idle. Copy63 saved correctly before the RTC data channel blocked with 180/182 slots accepted. Copy64 proposed the correct text with the wrong focus. Input, an empty save and an unsupported finish were blocked.
- Pick62, 63, 64 and 66 finished with no selection. Pick65 selected the first row when the third was requested. Its visible change qualified for verification and the judge rejected it. All five selection trials posted clicks.
- Of eleven finish calls, eight were refused locally and three reached verification. Two passed. Judge output becomes available only after the input grant has been revoked. Automatic correction from that grade would contaminate the trial.

## Timing

| Copy only, five attempts each | Exact file | Multiple inputs | First input median | Save shortcut median on exact files |
|---|---:|---:|---:|---:|
| Previous, original | 0/5 | 0/5 | — | — |
| Previous, +500 ms | 2/5 | 3/5 | 2.289 s | 3.663 s |
| Serial, original | 3/5 | 3/5 | 2.759 s | 3.794 s |
| Serial, +500 ms | 4/5 | 4/5 | 2.278 s | 3.451 s |

Times start at the end of the injected WAV. First input includes only attempts that posted an OS action. Save measures shortcut dispatch, with disk contents checked separately at the end. The 500 ms prefix adds to wall time before the command, so a shorter post-speech delay does not establish faster end-to-end operation. Comparing the two fixtures that both shifted arms saved correctly, copy63 went from 4.164 s to 3.395 s and copy65 from 3.161 s to 3.250 s. The former then lost transport. Comparing both new arms on the three shared correct files, copy66 improved from 7.721 s to 4.186 s, copy63 from 3.748 s to 3.395 s and copy65 from 3.794 s to 3.250 s.

The original-clock control decoded at 10.003 FPS with 1,230/1,230 slots accepted. Copy66 had one masked slot, one early refusal and one response cancellation. Three files passed verification, including two with an explicit finish. M4 counter deltas and planner requests were zero across all 15 new sessions.

## Remaining selection failures

The pick task took a median of 1.390 s to post its first click. The normalized full-screen coordinates mapped to (207,313), (227,313), (222,135), (237,189), (224,348) and (219,348) in chronological order on the 1024 × 768 desktop. In the actual screenshots the labels span x=237–776. Five proposals missed the entire column to the left. The remaining point (237,189) selected row one instead of row three (y=338–417). The last trial changed only x by five pixels on retry. Check the visual coordinate convention and feedback after a miss before tuning action throughput further. These traces alone cannot distinguish model grounding from upstream image processing.

In the CSV, `lead_ms` identifies the clock arm, `posted` lists physical inputs, `exact_type` scores a proposed argument even if refused, and `verify_ms` is the request time. Blank entries indicate unavailable measurements. See [verification rules](README.md#scheduling-and-grading-native-omni-trials) for the three outcome columns.
