# Where a click goes on the isolated X11 seat

[Protocol](README.md) · [Previous receipt experiment](receipts.md) · [Paired trials](grounding.csv)

## Calibration outside the scored sessions

The same 1024 × 768 disposable desktop was captured full-frame and resampled to 980 × 752. No letterboxing, crop or per-window offset enters the input transform. For either axis the guest uses `floor((v * (extent - 1) + 500) / 1000)`. This maps both endpoints of the declared 0–1000 range.

- On a separate Chromium fixture, 15 controlled clicks crossed x = 287, 506, 701 with y = 183, 281, 379, 477, 575. Each point was rounded to normalized space, posted by the guest XTest path and read back through XQueryPointer. Maximum pointer error was zero pixels. This only tests the input path.
- A separate full-screen H.264 capture was decoded locally, followed by JPEG encoding with the gateway settings (quality 89, no chroma subsampling). Measured radio centers were at x = 274, y = 178.5 + 96i, for i = 0 through 4. Mapping these pixel centers back to desktop space gave less than one pixel of error per axis against the reference points. This reconstruction does not inspect the model's final visual tensors.
- During the five original selection trials, the first submitted points landed 146–262 desktop pixels above the requested row center. The independent final screenshots agreed with the predicted misses. The controller does not have the row geometry or target index.
- A second controlled guest exercise measured two clicks on blank space, five successive changes of selection and one click on the already-selected choice. The local check reported no change twice, change five times and no change once. None of the calibration inputs count toward model performance.

### Bypass the desktop

A diagnostic sent one red circle on a uniform 980 × 752 background to 51278 with the original tool schema, a separate recorded Mandarin instruction and ten identical image slots per unit. It ran offline at inference speed. Each position used a fresh session. Only the first native proposal was read. No mouse, UI, text recognition, WebRTC or grader was involved.

| Intended x,y | Proposed x,y |
|---|---|
| 250,250 | 200,181 |
| 750,750 | 750,819 |
| 250,750 | 182,826 |
| 750,250 | 762,143 |
| 500,500 | 500,500 |
| 400,600 | 300,593 |

Only one proposal hit the 30-pixel-radius disk. The sign of the vertical error changes. A constant offset or global multiplier inferred from the five selection cases is unsafe. The error is already present at the model service output. The six probes do not separate checkpoint behavior, prompt adherence and server-side visual preprocessing. In the deployed stacking path, the first image and a horizontal strip of the remaining nine frames share one unit. Ten submitted frames per second do not imply ten independent visual decisions.

## Reviewed clicks

Set `FLAGDIVE_X11_PROFILE=omni FLAGDIVE_X11_GROUNDING=1` on the operator launcher with the updated guest surface. Omit the second flag for the unmodified tool receipt baseline. Only the isolated Linux seat uses this experiment. The model sees the same camera stream, audio, schema, full-screen coordinate system and tool descriptions as the baseline.

After XTest, the guest confirms pointer position and checks for a window transition or a persistent local pixel change. Two samples at roughly 90 and 190 ms are compared with the pre-click patch (up to 65 × 65). At least 32 common pixels must differ from baseline by at least 32 levels in some channel in both samples. This ignores remote changes and one-frame noise. A persistent hover or animation can still trigger it. The samples stay on the guest. Media capture continues throughout.

A miss retires dependent actions. The model receives its submitted point and local effect, then decides whether and where to click again. The guard rejects retries within 20 normalized units of any consecutive miss on the same surface. Three consecutive misses block more clicks there. A change of selection can still be wrong. The model is asked to inspect the highlight, and an independent judge scores the final pixels or disk after revocation. No automatic replay, application metadata, OCR, task text, click target suggestions or second model is used.

Two discarded development pilots preceded the matched run. A 0–100 percentage schema scored 0/3 because the model still proposed three-digit coordinates. A changed click description with an explicit numeric center example scored 0/4, including two late calls during drain. The example itself appeared among the retries. Both pilots stopped early and are excluded from the matched results. The final arm keeps the old schema, removes the example and caps extra waiting for pending results after the stop condition.

## Matched desktop run

The `ack` rows use the preceding [explicit receipt run](receipts.md) and `review` uses [4130a1e](https://github.com/flagos-ai/FlagDive/commit/4130a1e) on 51278. Each arm has five Chromium selections and five Chromium-to-Mousepad copies. The runner matched fixture material and WAV digests and used fresh windows for each trial. These are sequential runs with sampling variability. Changes in first proposals precede any click feedback and cannot be attributed to that feedback. Group C uses prerecorded audio without transcript hints. No microphone, AX, DOM, visual overlays, control IDs or automatic coordinate offsets.

All times in the CSV are milliseconds from the end of the recording. The first submit starts the guest input request. The first return includes transport and, in the review arm, guest checks after the actual click. The first delta is any changed capture after the first successful submission, including possible unrelated changes. Save records the shortcut return. Recheck records the model's finish request. The independent verdict comes later. Blanks indicate unavailable or inapplicable data.

Points and pixels list posted clicks only. Baseline pixels are reconstructed from the declared transform. Reviewed pixels are checked against the guest pointer. The vertical difference uses the first physical click and the intended row center in the selection task. Effects are per-click, in order. The judge never uses these effect labels to decide which row is correct. A model request to finish, a correct final result and a clean verified session are distinct.

### Cases

- Pick63 had identical initial PNGs and the same first normalized proposal (300,458) in both arms. The baseline requested finish after selecting the third row. Review observed a local change and later sent one idle reminder. The model submitted (298,584) and (296,698) at 8.078 and 11.162 seconds after speech. The raw pointer locations correspond to rows three, four and five. The final screenshot independently confirmed row five. The two corrections took 10.120 seconds from first to last submission.
- Pick62 and pick64 proposed more clicks close to an unchanged point. Three such proposals across these two trials were blocked. Pick65 selected the wrong row and stalled even though its local effect was detected and the result consumed.
- Copy62 and copy63 initially clicked on the source, then clicked into the editor and saved exact bytes. Copy64 moved focus to the editor but opened a menu at (767,81). The type and save tools were dispatched. The judge found an empty file and rejected completion. The window manager still reported the granted editor as active.
- Copy66 also opened the same application menu, at (772,81), and left an empty file. It never requested final verification. In both cases the number itself was correctly proposed by the model.

## Popup regression

The follow-up `menu` arm uses [ef942dd](https://github.com/flagos-ai/FlagDive/commit/ef942dd). X11 override-redirect windows can intercept keys without appearing in the managed client list. The guest now checks for a mapped on-screen input/output popup above the active frame after a reviewed click and before key or text injection. This conservative guard can also catch unrelated popups. It does not identify menus by name or inspect their contents. It cannot detect every in-app overlay, nor make the focus check and XTest input atomic.

A separate controlled regression reproduced the click at (767,81), detected the popup and refused both a text input and a save shortcut. The test verified an empty file, dismissed the popup using a separate controlled click and confirmed that subsequent test text could be entered and saved. It used a probe string in a disposable editor. The fixture's task grade for that string is false by design. This safety check is excluded from every model score.

## Results

| Measure | Original receipts | Local review | Review + popup guard |
|---|---:|---:|---:|
| Exact file or selection | 5/10 | 4/10 | 5/10 |
| Correct selection | 0/5 | 1/5 | 0/5 |
| Correct file | 5/5 | 3/5 | 5/5 |
| Verified and clean close | 5/10 | 4/10 | 4/10 |
| Model finish and verified | 5/10 | 4/10 | 3/10 |
| Selection median absolute first vertical error, px | 224 | 224 | 224 |
| Selection median first submit | 1.205 s | 2.040 s | 2.029 s |
| Copy median first submit | 2.110 s | 2.113 s | 1.152 s |
| Median save shortcut return on correct files | 3.362 s | 4.372 s | 3.489 s |
| Clicks posted | 13 | 19 | 18 |
| Near-miss refusals | 0 | 4 | 4 |
| Tool outputs consumed | 36/36 | 45/45 | 43/43 |
| Decision reminders | 3 | 7 | 6 |
| Server `invalid_function_call` errors | 0 | 0 | 0 |
| Transcript markup | 0 | 0 | 0 |
| Session errors | 0 | 0 | 3 |
| Accepted video slots | 2310/2310 | 2730/2730 | 2640/2640 |
| Held slots | 8 | 10 | 2 |
| Masked slots | 0 | 0 | 0 |
| Gateway decoded FPS | 9.988 | 10.003 | 10.006 |
| M4 requests | 0 | 0 | 0 |
| Additional planner requests | 0 | 0 | 0 |

All five initial selection PNGs matched byte-for-byte across the three arms. The two review arms checked the pointer against the requested pixel on all 37 posted clicks. No first click hit the intended selection. Median first-input request-to-return time across both tasks went from 180 ms to 432 ms and 471 ms. The helper now performs additional post-click checks before returning. Use first submit to measure decision and dispatch, not first return.

The final arm recovered from two initial no-effect source clicks and saved the correct files in copy63 and copy66. It never hit the popup during these ten trials. The guard's effectiveness on the specific popup comes from the separate controlled regression. The saved-file recovery cannot be attributed to the guard. Pick63 again selected row three and stalled. Pick66 moved the selection as far as row four but ran out of time. Ten frames per second and full result consumption were insufficient for reliable visual selection.

Three final sessions received a new tool proposal during input drain (pick62, copy64 and pick64). The controller failed closed without dispatching it. Copy64 had correct bytes but failed the clean-close check. Copy62 also had correct bytes and closed cleanly without a finish request. The CSV counts proposals accepted into the active session separately from session errors. The setup launcher also reported a transient XQueryTree BadWindow warning during initial window discovery. Both ten-trial batches reached a valid grant and ran through independent grading and cleanup.

These are small paired diagnostics on two tasks. The review path remains opt-in. The next experiment should compare visual preprocessing and coordinate grounding on held-out target positions, with a separate arm for visual rulers or a zoomed view. No production mapping offset was introduced.
