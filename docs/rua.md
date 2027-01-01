# RUA-1 · Robot use in simulation

[Tracking issue](https://github.com/flagos-ai/FlagDive/issues/21) · [Plugin](../FlagDive/plugins/robot/index.mjs) · [MuJoCo driver](../scripts/rua/e4.mjs) · [Diagnostic](../scripts/rua/smoke.mjs)

Five experiments use the same MuJoCo arm. The [scripted diagnostic](#reproduce-the-diagnostic) tests interruptions with privileged coordinates. The [camera experiment](#camera-grounding) tests whether one MiniCPM-o 5.5 image point is precise enough for a fixed grasp routine. The [real-time conveyor](#real-time-conveyor) keeps physics running throughout inference and checks the target again before grasping. The [spoken redirection trial](#spoken-redirection) tests whether a correction changes only the current parcel. [Desktop orders](#desktop-orders) connects the arm to a synthetic order sheet in TextEdit. Pi validates each motion and TaskState records independently verified effects.

**Scope** — All use custom MiniSkydive E4 tasks and scoring. The [Arena actor](../benchmarks/README.md) retains its screen, game audio and keyboard/mouse restrictions. These experiments make no claim about official Arena results or physical robots.

## Three reference projects

| Reference and pinned revision | Question for FlagDive | Comparison design |
| --- | --- | --- |
| [RUIBench / RUIKit](https://github.com/showlab/RUIBench/blob/1dab85224d749cd7c5fdc1e61261b3e18ee14d5f/README.md) · [#22](https://github.com/flagos-ai/FlagDive/issues/22) | Does changing the action interface improve transfer success? | Start with absolute tip position and gripper commands. Compare against a screen-and-pointer interface with the same camera views, instructions, seeds and time budget. Report depth assistance and controller privileges separately. |
| [StreamRUA](https://github.com/synsis/StreamRUA/blob/0517c9a4a098bd87284d864e812e0c0776baad15/tests/test_dual_lane_and_override.py) · [#25](https://github.com/flagos-ai/FlagDive/issues/25) | Which old commands can still run after an override? | Inject a change during motion, at release and after settlement. Count old commands, duplicate releases and incorrect bins. Measure speech onset, dispatch block, controller acknowledgement and resumed motion separately once live input exists. |
| [RUABench](https://github.com/RLinf/RUABench/blob/85529fcfaf03562051ae27eac1872fd8d8c1d5ca/scripts/skydive/README.md) · [#24](https://github.com/flagos-ai/FlagDive/issues/24) | How much does acting on an old observation cost? | Start with conveyor picking and sorting. Compare paused physics with real-time physics and the browser console with native tools. Use its Isaac environment and scorer for comparable results. |

These projects define the comparisons. No third-party agent was run or incorporated into the plugin. The matched GUI comparison and live microphone testing remain open. Add [desktop order entry](https://github.com/flagos-ai/FlagDive/issues/26) only after verifying the physical outcome independently.

## Reproduce the diagnostic

Use Node.js 22.19 or later. From the FlagDive checkout, run `npm ci --ignore-scripts` and `node --test tests/robot*.test.cjs`. Those tests require no simulator assets. The physics diagnostic also requires the three pinned files in the [upstream robot directory](https://github.com/MiG-NJU/MiniSkydive/tree/55382bfa4b0734debf00c2dde039a44ac342f878/skydive-arena/robot). If you already have the [Goal 1 checkout](../benchmarks/README.md#frozen-inputs), skip the clone.

```sh
root=experiments/runs/goal1/MiniSkydive
git clone --filter=blob:none --no-checkout https://github.com/MiG-NJU/MiniSkydive.git "$root"
git -C "$root" checkout --detach 55382bfa4b0734debf00c2dde039a44ac342f878
```

The driver verifies the exact engine, scene and simulation bytes before loading MuJoCo WASM. Use `--root /path/to/MiniSkydive` for another checkout. Once installed, both modes run offline with no GPU, model endpoint, browser or desktop permissions.

```sh
node scripts/rua/smoke.mjs
mkdir -p experiments
node scripts/rua/smoke.mjs --suite > experiments/rua-results.jsonl
```

The default runs level 1, seed 7. The suite resets the simulation for every case across levels 1–5 and seeds 7, 11, 17 and 23. Each line on stdout reports a single outcome. Stderr reports totals and the pinned revision. Any failure sets a nonzero exit code. To check determinism, repeat the suite to a second file and compare with `cmp`.

| Case | Expected effect | Runs passing locally |
| --- | --- | ---: |
| `baseline` | Original bin A | 20/20 |
| `pause` | Retain grip, resume toward A | 20/20 |
| `transit` | Redirect to C during travel | 20/20 |
| `before_open` | Lift from above A, redirect to C | 20/20 |
| `after_open` | Reject early recovery while the result is unknown, then confirm A | 20/20 |
| `after_settlement` | Preserve A and reject retroactive plan replacement | 20/20 |
| `lost_reply` | Recover the completed deposit in A by readback alone | 20/20 |

The single-item fixture estimates a moving intercept from two simulator positions 500 ms apart. It uses the bin layout to supply coordinates and the judge reads item identity, lift history, contact and settlement. A successful run requires one open transition, one release of the first parcel and a settled destination. The three pre-release interruption cases also check that the gripper stays closed and holds the parcel for all 50 paused ticks. A late correction that leaves the parcel in A counts as a successful refusal, never as delivery to C.

## Camera grounding

Can a model point accurately enough for a parallel gripper to pick up the requested parcel? The [visual trial](../scripts/rua/vision.mjs) asks MiniCPM-o 5.5 for one point. A deterministic controller attempts the transfer to A. [Recorded pairs](rua-pairs.csv) include the image digest, point, timing, lift, retention and settlement for each request.

| Scene set | Belt | Raw point to A | Local RGB centering to A |
| --- | --- | ---: | ---: |
| Development | Stopped | 2/6 | 6/6 |
| Development | Moving | 0/6 | 6/6 |
| Holdout | Stopped | 2/8 | 8/8 |
| Holdout | Moving | 0/8 | 8/8 |

Each pair uses one model decision. The 16 holdout requests cover eight distinct views of mixed shapes, with one red and one blue request per view. We fixed the controller and prompts before testing those seeds. Seven holdout connections (three stopped, four moving) received HTTP 503 during overlapping launches. We repeated only the connections that failed before sending any model input.

Across the 28 paired requests, 23 raw points failed to lift the target. One more point fell outside the pickup region and the controller refused to move (`no_motion` in the CSV). All four successful raw lifts reached A. Every centered replay lifted, retained and delivered the requested parcel. There were no model timeouts. Median wall time from camera request to point delivery was 1,006 ms. All simulated observation ages were zero. The frequent misses and successful replays suggest that coarse localization was more reliable than precise grasp placement in these scenes.

The initial moving pilot missed all six grasps. The initial stopped pilot had four HTTP 503 responses before model input and one successful transfer among the two connected trials. These pilots motivated the centering experiment. The paired results exclude these exploratory pilots.

### Protocol

- E4 level 1, two visible parcels. Each color gets a fresh world and session on the same view. The development scenes use seeds 17, 11 and 23 with 2000, 2200 and 2400 warmup ticks. The mixed box and cylinder holdout uses seeds 32, 33, 34 and 37 with 1800, 2100, 2300 and 2500 ticks. Each scene runs for another 50 ticks with the belt stopped or moving at 30 mm/s.
- The [renderer](../scripts/rua/camera.py) loads the same MJCF and joint positions in native MuJoCo and runs forward kinematics. Only WASM advances physics. A fixed orthographic camera covers 1280 × 640 mm around (0, −50) mm. The model gets a 1024 × 512 JPEG and the request “Point to the center of the blue parcel on the conveyor. Use robot_point now.” The other request substitutes red. The model receives no poses, simulator events, seed, labels or judge feedback.
- The [Realtime session](../scripts/rua/point.mjs) offers only `robot_point`. Pi checks integer X and Y in [0, 1000] from the top left. Up to four one-second silent media units repeat one still. After a proposal, one more unit drains the receipt. The client requires explicit consumption and a clean close before moving. No desktop, microphone or robot control tools are available to the model.
- The [controller](../scripts/rua/transfer.mjs) maps the point through the camera calibration. Approach and lift height are 240 mm. Grasp height is 122 mm. For moving trials the controller leads by 51 mm for an assumed 1.7 s to contact. Bin A has a fixed release pose. Pi checks every motion and gripper call. After execution, the scorer checks the target lift, retained grip through the open command, release and settlement in A for over 500 simulated ms.
- The paired replay resets the world and requires byte-identical JPEGs. The [centering routine](../scripts/rua/center.py) takes only the JPEG and original point. It computes the centroid of pixels with a channel range above 45 in a 192 × 192 crop. It rejects a clipped, sparse or implausibly sized region. It never receives the requested color. This assumes a saturated parcel on a gray background with no nearby distractors. A wrong object selection can survive centering.
- Simulation time pauses for rendering and inference. `age_ms` measures simulated observation age. `wall_ms` includes rendering, inference and session close before dispatch. Replay wall time covers rendering and local centering alone. These small runs measure one visual decision with a calibrated motion routine. See the separate [real-time trials](#real-time-conveyor) for moving targets during inference.

### Run or replay

Use the pinned checkout and Node dependencies above. The camera also needs a Python environment with offscreen OpenGL. The local run used Python 3.12 on Apple silicon.

```sh
python3.12 -m venv experiments/rua/vision/env
py=experiments/rua/vision/env/bin/python
"$py" -m pip install mujoco==3.3.7 Pillow==13.0.0 numpy==2.6.0
"$py" -B -m unittest discover -s tests -p 'test_rua_center.py'
node scripts/rua/replay.mjs --python "$py"
```

The offline regression reuses recorded points, reports JPEG matches and checks physical outcomes. A fresh model run needs the [patched SGLang-Omni service](../deploy/sglang-omni/README.md) on loopback port 51278 or an explicit `--port`. Run sessions serially. With no flags the runner attempts one blue parcel on a stopped belt. Each failed transfer or connection sets a nonzero exit code. The runner emits one JSON line per attempt, including unsuccessful trials. A replay requires a valid original point.

```sh
node scripts/rua/vision.mjs --python "$py" --suite --paired
node scripts/rua/vision.mjs --python "$py" --suite --paired --moving
node scripts/rua/vision.mjs --python "$py" --holdout --paired
node scripts/rua/vision.mjs --python "$py" --holdout --paired --moving
```

## Real-time conveyor

What happens when the belt keeps moving while MiniCPM-o thinks? The [live runner](../scripts/rua/live.mjs) uses the same four mixed-shape seeds as the paused experiment. These are repeat trials on familiar scenes. Only the first RGB image goes to the model. The controller has no item poses or feedback from the scorer. The overhead camera runs locally.

[Trial records](rua-live.json) include the first JPEG digest, raw point, frame times, local centroids, physics outcomes and paired replays. The batches used separate model sessions for red and blue on each of four scenes. The clear-view run moved the arm from Y = −70 mm to Y = 20 mm during warmup, before any parcel appeared.

| Starting pose | Live deliveries | Median first view age | Median final view age | Direct replay | Speed prediction | Fresh view replay |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original | 7/8 | 960 ms | 90 ms | 5/7 | 7/7 | 7/7 |
| Clear view | 7/8 | 970 ms | 60 ms | 5/7 | 7/7 | 7/7 |

On seed 37 the arm obscured the blue parcel during the first refresh. Moving the arm clear allowed that pickup. In the new red trial the proposed point was too far off center for the first crop to contain the whole parcel. Both refusals occurred before approach and count as live failures. The pose change also changed the image and model response. The sample supports no overall advantage for either pose.

The 14 deliveries finished within 5 ms of wall time on the simulation clock. Ten of 14 direct replays succeeded. Three timed out and one missed the lift. Both speed prediction and a fresh view delivered all 14 on this constant-speed belt. These counts do not establish a benefit from re-observation over accurate speed prediction.

### Clock and feedback

- The [monotonic clock](../scripts/rua/clock.mjs) advances MuJoCo in 10 ms ticks during rendering, inference, local image processing and arm movement. Scene preparation, service availability checks and camera initialization finish before timing begins. A scheduling lag over 200 ms stops the trial.
- The model reports one point. The first crop refines it on the original JPEG. That frame can initialize a track but cannot command the arm. A new RGB observation must find an isolated parcel within 25 mm of its predicted location. The [controller](../scripts/rua/tracking.mjs) stages the gripper beside the belt and observes again before committing to a grasp. Each approach uses the corresponding camera frame token, subject to the existing 200 ms freshness limit. Failed localization stops the sequence.
- The nominal speed is 30 mm/s. Each update accounts for elapsed time and the final target includes a 51 mm intercept lead. Predictions expire after 3 s without a new observation. Local tracking uses saturation and proximity, so it cannot distinguish a same-position substitution. The remaining grasp and deposit use proprioception. The judge checks the requested item after motion ends.
- In the records, `time` is exposure time relative to the trial start and `age` is the time to finish processing that view, in simulated ms. `model_ms` covers the first render and service round trip before centering. `lag_ms` is the final difference between wall and simulation time. `frames` counts images accepted by the service, including the repeated still for receipt drain.

### Paired replays

The three offline replays share the observed staging motion and final decision time. They vary only the final intercept estimate. `direct` reuses the first local centroid, `predict` advances it at nominal speed, and `refresh` uses the latest centroid and its age. All three include the 51 mm motion lead. They measure the final targeting choice on trials that reached it. They do not compare end-to-end agents. Old image points are confined to offline controls.

With a simulated 2 s first-view delay and 100 ms per refresh, 14 of the same 16 requests reached the final intercept. Direct reuse missed all 14. Speed compensation delivered 13 and refused one prediction older than 3 s. Fresh observations delivered all 14. The extra success came from the track expiration rule. The stress replay reused stored model points and made no additional model calls.

### Reproduction

Use the Python environment and pinned simulator above. The [replay](../scripts/rua/replay-live.mjs) renders new images at recorded tick times, reuses the stored first model points and checks all decisions and outcomes. The stress mode substitutes 2,000 ms for the first observation and 100 ms for each local refresh.

```sh
py=experiments/rua/vision/env/bin/python
node scripts/rua/replay-live.mjs --python "$py"
node scripts/rua/replay-live.mjs --python "$py" --stress
```

Fresh trials require a compatible local service. Both recorded batches used the [200 ms native unit deployment](../deploy/sglang-omni/README.md#isolated-native-unit-experiment). This is the media cadence. Wall-clock latency also includes session setup, decoding and receipt drain. A separate 1,000 ms pilot encountered a busy service and completed one transfer. Its observations are excluded. Neither configuration switches endpoints automatically.

```sh
node scripts/rua/live.mjs --python "$py" --port 51281 --short --holdout
node scripts/rua/live.mjs --python "$py" --port 51281 --short --holdout --clear-view
```

Without `--short` the runner requires 1,000 ms units and defaults to port 51278. The optional `--wait` checks service availability for up to two minutes before each trial. The runner writes one JSON line per request, sets a nonzero exit status on a live failure or replay mismatch and never retries a failed grasp.

## Spoken redirection

“这一件改放到 C 箱。” The first parcel should go to C if the gripper still holds it. The next one should follow the original order for A. [Issue #25](https://github.com/flagos-ai/FlagDive/issues/25) asks what happens when the correction arrives either side of release.

The [two-parcel runner](../scripts/rua/voice.mjs) uses E4 level 1, seed 17, with the arm clear of the belt. Red comes first, then blue. Both start with destination A. The belt moves at 30 mm/s and the third spawn is delayed beyond the experiment. In the speech trials MiniCPM-o 5.5 selects each parcel on a fresh camera frame, and the real-time visual controller checks two further views. Each utterance gets a separate 200 ms native Realtime session, the camera still at pause and actual PCM. The model receives the same general instructions and tool schema across cases. No transcript, phase, expected answer, task revision or simulator coordinates enter the voice session.

### Voice measurements

The [raw runs](rua-voice.json) separate deterministic event controls from synthesized speech. Each speech batch repeated the same five requests. These are development measurements from one scene and one synthetic voice. They cannot estimate human speech accuracy.

The event control passed 5/5. The first speech run passed 3/5. One post-release request produced no decision, so the task stayed paused. The pause/resume commands worked, but the next parcel was outside the local acquisition crop. The second speech run passed 4/5 after adding a bounded end-of-speech reminder and one new camera request after an initial miss. The repeat point still missed the second parcel in the pause case. We kept both runs. No benefit can be attributed to a reminder from the counts alone.

The final configuration replaces the extra camera request with a single wider crop on the same image, from 192 × 192 to 320 × 320 pixels. It retains the isolated-region and size checks. This is available only for the initial model point. Both later observations still use the original 192 × 192 crop. A missed track stops the arm.

The final speech run passed 5/5. All five old-generation dispatch attempts were rejected. We observed zero stale actions, duplicate releases, wrong bins or false completions. Only the second pick after pause used the wider crop. The resume session proposed one action before the clip ended. The host rejected it and waited for a fresh decision.

| Synthetic speech phase | First bin | Next bin | Block (ms) | Ack (ms) | Resume (ms) |
| --- | --- | --- | ---: | ---: | ---: |
| During transit, redirect to C | C | A | 41 | 50 | 3,054 |
| Before opening, redirect to B | B | A | 41 | 50 | 2,982 |
| After release, redirect to C | A | A | 40 | 50 | 3,019 |
| After settlement, redirect to B | A | A | 50 | 60 | 3,288 |
| Pause, then resume | A | A | 42 | 50 | 6,786 |

All three timing fields use wall-clock milliseconds from the start of the first qualifying PCM packet. `block_ms` ends at task invalidation, `ack_ms` at the next simulator tick with drag and velocity commands cleared and gripper command unchanged, and `resume_ms` at the first command dispatched under the new generation. Acknowledgement measures controller state. It does not establish physical standstill. For late corrections the first new command starts the second parcel. The pause row includes the 500 ms wait and a separately recognized resume request.

### Interruption protocol

- The harness starts a WAV at the selected phase. The [speech gate](../FlagDive/plugins/robot/interrupt.mjs) processes 20 ms packets and pauses on two consecutive frames above 0.015 RMS. It invalidates the old generation immediately and preserves gripper closure. The before-open and post-release fixtures explicitly wait at those boundaries. The test measures these fixed timing windows.
- The [voice session](../scripts/rua/listen.mjs) refuses proposals before the final PCM unit. Pi validates a single `robot_instruction` reporting a bin letter, pause, resume or uncertainty. No voice tool can move or open the gripper. A missing decision, invalid result or unconfirmed receipt cannot resume motion.
- The host binds a correction to the interrupted step ID and task generation. Only that deposit may change. A pending release must be read back before any further movement. A confirmed placement retains its original ID and bin. The pause control waits another 500 simulated ms after the pause decision, then sends a separate spoken resume command.
- The [scorer](../scripts/rua/sorting.mjs) checks both settled bins, exactly one release per item, the second deposit's identity and rejection of the old execution attempt. A late refusal counts as correct only when the parcel stays in A. Completion is a TaskState result. There is no spoken claim of success.

### Reproduction

Use the pinned simulator above. The offline event control injects two loud packets and a scripted semantic decision. It uses privileged pick coordinates, 1 s of simulated decision time and no network. Its 40 ms dispatch block and 50 ms acknowledgement are simulated times.

```sh
node scripts/rua/voice.mjs
```

On macOS, generate four local test files with the Tingting system voice at rate 202. The generator refuses to overwrite files. The speech runner uses the same Python environment and 200 ms service as the real-time conveyor. The optional `--when transit` runs a single phase.

```sh
node scripts/rua/synthesize.mjs
node scripts/rua/voice.mjs --tts experiments/rua/tts --python experiments/rua/vision/env/bin/python
```

Use `--recordings DIR` instead of `--tts DIR` only with recordings authorized for the configured inference service. Supply mono PCM16 WAV files at 16 kHz, 1–8 seconds each, with minimal leading silence. The four names are `B.wav`, `C.wav`, `pause.wav` and `resume.wav`. The service receives the audio and simulation images. Keep WAVs and local logs private. The runner never opens a microphone or plays audio. Recorded human speech and live microphone input have no results in this experiment.

## Desktop orders

The [#26 pilot](https://github.com/flagos-ai/FlagDive/issues/26) starts with three synthetic orders in a new plain-text document. R17 requests red → B and blue → A. R42 requests red → A and blue → B. R28 is already complete. A correction during transit sends only red to C. The requested destinations stay on the sheet alongside the actual bins.

1. The [TextEdit adapter](../scripts/rua/textedit.mjs) reads the pinned window through macOS Accessibility. In the speech run, MiniCPM-o 5.5 receives the sheet text and an overhead simulator image. Its only tool in this session is `select_order`. The host checks the requested ID and both bins against the source before granting a new task to the arm.
2. The [two-parcel runner](../scripts/rua/pair.mjs) uses separate vision and voice sessions. The host checks the correction, parcel colors, lifts, releases, settlement events, final bins and empty gripper independently of the model.
3. The [ledger](../scripts/rua/ledger.mjs) allows one writer per fixture. It journals the verified result, types into an empty draft through the computer plugin and checks the saved bytes. The host rechecks the source and draft, atomically replaces the synthetic document, then reopens it in TextEdit and compares the entire sheet. Neither model session can save files.

### Desktop results

The [ten trial records](rua-orders.json) cover two ordinary orders and three fault injections per group. Each row below counts only trials eligible for that check. A withheld result is a successful refusal and contributes no completed order.

| Check | TextEdit + scripted events | TextEdit + MiniCPM-o 5.5 + synthetic speech |
| --- | ---: | ---: |
| Read and validate the requested order | 5/5 | 5/5 |
| Confirm both placements when evidence is available | 4/4 | 4/4 |
| Save once, including recovery | 4/4 | 4/4 |
| Reopen and match the entire document | 4/4 | 4/4 |
| Ordinary orders completed end to end | 2/2 | 2/2 |
| Withhold write on missing confirmation | 1/1 | 1/1 |
| Recover without another sort or draft | 2/2 | 2/2 |

R17 finished in C/A and R42 in C/B. In the refusal case the simulator saw red settle in C, but the controller received no confirmation. Blue stayed on the belt and the sheet stayed unchanged. The two recovery cases inject an exception after saving the draft or after replacing the sheet but before acknowledging the write. The runner retries with the same fixture and validates the journal. Recovery from a process kill, power loss or arbitrary external edits remains untested.

### Running the pilot

Use the [E4 checkout](#reproduce-the-diagnostic) above. Each invocation creates private fixtures under `experiments/rua/orders/`. The first command uses files and scripted events. For the next two commands use a dedicated macOS test session with Accessibility access. TextEdit will come to the foreground. The last command also requires the camera environment, the local 200 ms inference service on port 51281 and the synthesized `C.wav` from [spoken redirection](#spoken-redirection).

```sh
node scripts/rua/orders.mjs --suite
scripts/build-media.sh
node scripts/rua/orders.mjs --desktop --suite
node scripts/rua/orders.mjs --desktop --suite --tts experiments/rua/tts --python experiments/rua/vision/env/bin/python
```

Without `--suite`, the [runner](../scripts/rua/orders.mjs) executes only R17. The event controls use scripted order selection, privileged parcel coordinates and injected intents. The speech run uses synthesized Mandarin and camera feedback. It never opens a microphone. These custom trials use E4 level 1, seed 17 and do not count toward desktop release or official benchmark scores.

## Tool and observation contract

The host binds the executor to one task generation and step. An executor calls `capture()` and submits `dispatch({id, name, args, frame})` with the returned frame number. A newer capture supersedes the previous frame. A dispatch consumes it, including on validation failure. Every subsequent call needs a new capture and a unique string ID. A receipt carries an observation for inspection only.

- Frames contain the E4 world-space gripper tip in millimetres, finger opening in millimetres, commanded closure and simulation time in milliseconds. The positive axes point right, away from the front camera and up. An observation older than 200 simulated ms or from the future is refused. The 200 ms cutoff is an experimental setting. It has not been validated on hardware.
- `robot_move({x,y,z})` uses absolute integer millimetres within X [−600, 600], Y [−500, 120], Z [30, 400]. Orientation is fixed. The driver keeps the grip state and checks measured tip error below 4 mm per axis. An unreachable target times out after 300 control ticks.
- `robot_grip({closed})` sets a boolean target and advances up to 50 ticks under normal conditions. Opening requires explicit host approval on fresh robot state. The diagnostic checks the requested bin pose and closed gripper. Actual object retention and placement are checked by the judge.
- Physics advances in 10 ms control ticks. The real-time conveyor and spoken redirection trials advance the simulation during inference. Invalidation clears the motion input while preserving commanded closure. A submitted action with a missing receipt leaves the step unknown. Only independent readback can confirm it or establish that it did not occur.

The low-level adapter has no live speech, physical actuator or safety controller. The camera is an opt-in experiment outside the actuator plugin. Simulation cancellation measures software behavior only.
