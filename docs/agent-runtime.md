# Shared Agent Runtime

[createAgentRuntime](../FlagDive/pi/agent.mjs) coordinates a linear plan across computer and robot adapters. Its first client is the [desktop order pilot](rua.md#desktop-orders). The host supplies the plan, adapters, synchronous authorization policy and a shared writer scope. No additional model or service is required.

| Interface | Contract |
| --- | --- |
| Interaction | A trusted frontend calls `task.control` with `task_id`, `revision`, `generation` and `kind`. A transcript, acknowledgement or question grants no action. `stop_speech` affects playback only. |
| Decision | `task.run(decide)` offers one pending step and a public progress snapshot. The decision returns only `{kind, args}`. The host checks the kind and authorizes the arguments. Each adapter must validate arguments against its tool schema. |
| Grounding | A step may require `target` and `space`. The locator binds coordinates and uncertainty to the device, target, observation ID, capture time and expiry. Screen pixels, camera pixels and robot millimetres have separate types. The adapter owns calibration and checks target validity. |
| Execution | The runtime admits one action per shared scope. The adapter uses its existing Pi tools, calls `ctx.guard()` before each effect, reports acceptance and independently verifies the outcome. Device stop and hold bypass ordinary admission. |

## Identity and recovery

The runtime assigns task, step and action IDs. Each submission depends on the verified prefix of step IDs. Pausing or taking over retires the execution generation immediately. To amend a paused task, submit an authorized `revise` or `append` with the current identity. Only pending steps can change. This increments the plan revision and leaves execution paused. A separate authorized `resume` rechecks earlier effects. Cancellation is terminal.

The adapter calls `ctx.accepted()` during dispatch. Its verifier calls `ctx.observed()` after obtaining evidence and returns true only when the intended effect is proven. A missing acknowledgement or inconclusive result blocks dependent actions. The host can inspect late replies by action ID. They cannot advance the task. Recovery requires an independent readback of `confirmed`, `absent` or `unknown`. Only definite absence allows a fresh submission of the same step, and it requires another explicit run.

Runtimes share one process-local writer by default. Use a separate scope object only for independent devices. Busy writers reject concurrent submissions and recovery. The scope does not coordinate separate processes. Device limits, motion control and emergency stops remain device responsibilities. Time values use the host's monotonic clock in milliseconds. The host must translate device timestamps before comparing them.

The adapter's optional `stop` hook starts immediately on cancellation or interruption. The writer remains occupied until both dispatch and stop settle. A thrown error, rejected promise or explicit false result records `stop_failed` and blocks the entire writer scope, including recovery. There is no automatic reset. The host must verify the device is safe before reinitializing that scope.

## First integration

The [ledger](../scripts/rua/ledger.mjs) checks the selected row against the file, runs the E4 two-parcel skill, then publishes and reopens the order. The skill keeps its own interruptible sequence. Desktop and robot plugins check the parent grant at native action boundaries. The order pilot uses a private fixture lock and durable journals in addition to the process-local writer. The arm action ID links the start marker to verified placement evidence.

The host compares the first desktop read with the saved sheet before passing its contents to the selector. It checks the sheet again after selection. A fresh invocation with a start marker alone refuses another pick. A verified placement can recover a missing or empty draft. An unexpected nonempty draft blocks publication. If the source already matches the final sheet, only the reopen check runs. Other clients must provide their own persistent recovery. The shared runtime keeps its receipts in memory.

Run the local checks without a model, native desktop or physical robot.

```sh
node --test FlagDive/pi/agent.test.mjs tests/computer.test.cjs tests/robot.test.cjs tests/robot-orders.test.cjs
node scripts/rua/orders.mjs --suite
```

## Live two-model order pilot

Both live series below used the pilot changes on top of FlagDive commit `3226871` (#42). The CSV files contain per-trial summaries.

[Trial results](rua-agent-orders.csv) cover synthetic file-backed orders on the shared runtime from #42. MiniCPM-o 5.5 selected a row and interpreted a prerecorded synthetic voice correction during transit. Innata-0 Understanding located each parcel in the E4 camera's conveyor strip. The host projected the point into the full frame, reacquired the parcel twice using RGB tracking, executed the motion and verified the bins. These runs used local files and simulated physics. They did not exercise TextEdit or physical hardware.

| Series | Result |
| --- | --- |
| Cold first attempt | R17 stopped before picking. The first observation was 4,140 ms old after localization and refinement. The 3,000 ms limit held and the sheet stayed unchanged. |
| Warm suite | Both normal orders completed. Unconfirmed placement withheld the write. Interrupted publication and lost acknowledgement recovered. Each of the five fixtures invoked sorting once. |
| Restart with explicit warmup | A separate scene took 2,620 ms to warm up. R17 then completed with a first observation age of 1,080 ms. This is a single restart test. |

The five warm cases used the same correction to redirect red to C. The old command was rejected in all five. Speech onset to blocking took 40–49 ms. This measures the local interruption gate, excluding subsequent speech interpretation. Nine warm localization requests took 431–439 ms at the model service. First-view age also includes rendering, transport and image refinement. The cases exercise recovery on repeated fixtures and do not estimate general accuracy.

### Reproduction

Use the [E4 camera setup and order fixtures](rua.md#desktop-orders), a MiniCPM-o 5.5 realtime service in 200 ms mode on loopback port 51281, and a directory containing the synthetic correction `C.wav`. In the Innata CUDA environment with Transformers 4.57.6, PyTorch, Pillow, FastAPI and Uvicorn, launch the optional local service.

```sh
python scripts/rua/innata_belt.py --checkpoint-path "$weights" --port 18081
```

On the simulation host, the executable adapter reads a JPEG and color from standard input and must forward `--belt`. Use `scripts/rua/innata-adapter.py` when the service is on the same loopback interface. For a remote service use an authorized transport to run that adapter in the service environment.

```sh
node scripts/rua/orders.mjs --python "$py" --tts "$clips" --belt-adapter "$adapter" --warmup --suite
```

Warmup uses a throwaway simulation with a different seed, logs timing separately to stderr and discards the coordinates. Omit `--warmup` to measure the first request directly. Omitting `--suite` runs just R17. The adapter must return the matching image digest, color, crop mode and canonical integer coordinate pair. Missing or stale predictions stop the trial without switching locators.

## Live TextEdit and E4 follow-up

[Five macOS trials](rua-textedit-dual.csv) used real TextEdit windows, MiniCPM-o 5.5 for order selection and speech interpretation, and Innata-0 Understanding for conveyor localization. The orders and prerecorded speech were synthetic. Robot motion and placement evidence came from E4. One scripted desktop preflight and a separate 4,328 ms locator warmup are excluded from the five trials.

| Order | Condition | Observed outcome |
| --- | --- | --- |
| R17 | Normal | Red went to C and blue to A. TextEdit reopened the updated sheet. |
| R42 | Normal | Red went to C and blue to B. TextEdit reopened the updated sheet. |
| R17 | Placement confirmation withheld | The arm result remained unknown. The source matched the original bytes and no draft was staged. |
| R17 | Interrupted before publication | Recovery published the verified draft without restaging or repeating the sort. |
| R17 | Lost acknowledgement after publication | Recovery only reopened and checked the updated sheet. |

All five trials rejected the superseded command and entered the sorter once. The local interruption gate blocked the previous action 41–50 ms after speech onset. This excludes interpretation time. The nine locator replies matched their camera image digests, target colors and crop coordinates. First-view ages ranged from 1,040 to 1,120 ms. The four published sheets had matching arm action IDs, two verified lifts and releases, an empty gripper and matching final file hashes.

In the CSV, elapsed time runs from the first order dispatch through the last receipt, including recovery where applicable. A draft stage counts a call to the editor. Publication is tracked separately. Blank verified bins indicate missing evidence.

To reproduce, use the two-model setup above in a macOS test session with Accessibility permissions. TextEdit comes to the foreground. Each trial creates a fresh sheet. Only verified placements proceed to a blank sibling draft. Run the event preflight before the live suite.

```sh
scripts/build-media.sh
node scripts/rua/orders.mjs --desktop
node scripts/rua/orders.mjs --desktop --python "$py" --tts "$clips" --belt-adapter "$adapter" --warmup --suite
```

## Three pending orders in TextEdit

Pass `--order-queue` to the order pilot to run one three-parcel batch with E4 seed 17. The synthetic sheet lists requested and actual bins separately. Orders 1, 2 and 3 request A, A and C. Orders 1 and 3 are both red. Order 4 is already complete and must remain byte-for-byte unchanged. The fixture deliberately tests order identity when color alone is ambiguous.

MiniCPM-o reads all three requested bins in one `select_order` call. The host checks these against the sheet before starting the batch. In transit with parcel 1, the voice session hears a prerecorded request to send either order 2 or order 3 to B. Only the matching pending deposit may change. Innata-0 locates each parcel, and the host tracks the image and controls simulated motion. The uncorrected destinations stay visible on the sheet.

The shared runtime treats the queue as one sort step. The arm controller owns six ordered pick and deposit steps. Publication requires all three lifts, releases and settlements, an empty gripper, rejection of the stale action and a changed step ID only at the expected deposit. A missing placement confirmation blocks the entire write. A verified journal can finish publication without repeating picks. Both voice scenarios use the same batch identity on a given sheet, so changing the correction cannot bypass an unresolved start marker.

Use the [three-order clips](rua.md#redirecting-a-numbered-order) named `order2B.wav` and `order3B.wav`. The first command uses scripted events with no inference or desktop access. The second creates the synthetic audio. The last uses the same services, macOS test session and Accessibility permissions as the live TextEdit pilot above.

```sh
node scripts/rua/orders.mjs --order-queue --suite
node scripts/rua/synthesize.mjs "$queue_clips" --order-queue
node scripts/rua/orders.mjs --desktop --order-queue --suite --warmup \
  --python "$py" --tts "$queue_clips" --belt-adapter "$adapter"
```

### Three-order pilot results

The [five live trials](rua-runtime-queue.csv) used real TextEdit windows, MiniCPM-o 5.5 and Innata-0 Understanding with simulated E4 motion. They ran on the queue changes based on `08ab4d1`. The first two trials changed only the spoken order number. The failure injections all used order 2. A scripted window check and an independent 4,193 ms camera warmup preceded the suite.

| Scenario | Verified actual bins in order | Desktop outcome |
| --- | --- | --- |
| Redirect order 2 | A, B, C | Published and reopened |
| Redirect order 3 | A, A, B | Published and reopened |
| Withhold first placement confirmation | Unknown | No draft or publication |
| Interrupt before publication | A, B, C | Published the existing draft |
| Lose the acknowledgement | A, B, C | Reopened the published sheet |

The 13 locator requests took 423–430 ms each at the model service. First-view age including transport and refinement was 1,010–1,320 ms. The local interruption gate blocked commands 41–42 ms after speech onset, before interpretation. Both normal trials finished in about 37 seconds. Each run entered the batch sorter once. All four publications retained the completed fourth row. No superseded command executed.

In the CSV, `changed_step` is the zero-based deposit index in the six-step arm plan. `stages` counts editor draft writes. Elapsed time spans the first dispatch through the last receipt, including recovery. Empty bins mean that the batch was withheld. This small fixed scenario tests integration and does not measure general speech accuracy or physical robot safety.
