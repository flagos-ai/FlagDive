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
