# Conversational control of a background task

This opt-in interface follows the foreground/background split described by
[MOSS-Live](https://github.com/OpenMOSS/MOSS-Live/blob/main/README.zh-CN.md).
No service, microphone or desktop connection starts on import. The existing
desktop and robot entry points keep their defaults. Goal 1 uses MiniCPM-o
alone. SkyCUA and the MOSS client contract are isolated integration seams.

## Host interface

```js
import {createLiveTask} from './FlagDive/pi/live-task.mjs';
import {miniForeground} from './FlagDive/pi/live-adapters.mjs';
import {Realtime} from './FlagDive/solo/realtime.cjs';

// Host-owned inputs. Use the same writer scope as other clients of this desktop.
const task=createLiveTask({plan,devices,authorize,decide,stopSpeech});
const token=task.token();
const unsubscribe=task.subscribe(({confirmed,steps,status})=>showProgress(confirmed,steps.length,status));
const voice=new Realtime({
  ...miniForeground(task,{respond:(id,result)=>voice.respond(id,result),onCorrection}),
  transport,emit,onAudio,onSpeech,onCancel,onClose
});
const work=task.drive(token);
// The host owns transport startup and audio. Never await work in the audio pump.
// Local pause and emergency stop are independent of any remote response.
await task.interrupt();
await task.settled();
await work;
unsubscribe();
```

- Each plan step carries device, kind and ttl_ms. Optional objective and
  constraints are private. The asynchronous decision callback receives the
  runtime context plus a private step copy and returns only kind and args.
  Honor AbortSignal even while waiting for frames. Use a bounded transport.
- [Shared Agent Runtime](agent-runtime.md) remains the only writer. The
  host must validate arguments and constraints at authorization and at the
  device boundary. Call ctx.guard immediately before effects, ctx.accepted
  after dispatch and ctx.observed on independent verification. Check receipts
  by task_id, revision, generation, step_id and action_id. A verified prefix
  advances progress. An uncertain effect requires device.readback before reuse.
- Use task.control with a captured task.token() and a semantic kind. Query,
  aside, unrelated, transcript and ack do not change execution. stop_speech
  only stops playback. A trusted interrupt invalidates the generation and
  starts stopping playback immediately. task.emergencyStop() cancels locally,
  even during reconciliation. Await settled() to drain active drives. A device
  stop failure remains a shared writer fault. Do not treat cancellation as
  proof of physical recovery.
- The MiniCPM profile permits only background_task, uses the host's explicit
  1000 ms / 10 Hz Omni transport and binds one channel to one generation.
  After a control boundary bind a new channel. Only counts and state return
  through the tool result. The frontend cannot resume or create a new writer.
  Do not pass transcript text into control.
- A correction pauses and drains. The trusted onCorrection(change, pausedState)
  returns a pending step_id and a patch of existing constraint keys. The host
  must validate the change and allowed values. Patches are shallow. Other
  keys and pending steps are retained. A new revision remains paused. With
  separate user authorization, call task.control with the new stamp and kind
  resume, then task.drive with the current stamp. Stop, takeover and failed
  verification must never trigger implicit continuation.

## Optional adapters

skyDecision({observe,act,isCurrent}) accepts a host-approved PNG observation
with id, width and height. The host supplies act(json, signal) targeting
[SkyCUA v1](https://github.com/Accio-org/SkyCUA/blob/41490cd327296e3fdfae4b166487cea679f2cfa6/src/skycua/serving/wire.py)
POST /v1/cua/act after checking /v1/cua/info. The adapter requests a single
stateless step. No history is inferred from episode_id. Foreign request IDs,
stale frames, batches, repetitions and terminal claims cannot advance the task.
The device must revalidate args.observation_id and args.action at dispatch
against the current surface, dimensions, coordinate convention and permission.
No live endpoint is configured. Do not attach to an evaluation worker.

For the [MOSS client protocol](https://platform.moss.cn/docs/reference/moss-live)
the application can pass run=mossRunner(prepare) to the official SDK bridge.
Only opt in on a separately approved session with delegation.type=client.
Create one runner per session. The host must authorize each request, including
reasoning requests, and return a fresh, unstarted live task from prepare.
Never accept model-provided device grants. Duplicate identifiers fail closed.
The runner reports silent progress and returns a verified count. It remains
pending while paused. The SDK owns correlation, timeout, acknowledgement and
transport. A server cancellation aborts the task locally. No SDK dependency
is required by FlagDive.

## Offline reproduction

```sh
npm ci --ignore-scripts
npm test
node --test FlagDive/pi/live-task.test.mjs
node scripts/measure-live-task.mjs
# Optional SDK bridge test in a temporary directory. Reuse FlagDive's ws.
sdk=$(mktemp -d)
npm pack --ignore-scripts @mossai/mosslive@0.1.0 --pack-destination "$sdk"
tar -xf "$sdk/mossai-mosslive-0.1.0.tgz" -C "$sdk" package/sdk package/package.json
mkdir "$sdk/node_modules"
ln -s "$PWD/node_modules/ws" "$sdk/node_modules/ws/ws"
node scripts/check-moss-bridge.mjs "$sdk/package/sdk/index.mjs"
```

The measurement exercises 100 independent synthetic blocked decisions with
six neutral events each, one correction and a local verifier. Blocking ends
at the AbortSignal callback. Correction ends on verified mock execution
with immediate host authorization. These timings exclude recognition, model
inference, actual audio output, device execution and network delay. The SDK
check uses real bridge code with simulated inbound events and acknowledgements.
No paid calls, live model evaluation or physical device tests are involved.
