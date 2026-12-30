# Real-window computer benchmark

This macOS experiment measures the difference between a model that can only see window pixels (C) and one also offered a scoped AX observation (B). Both use the same MiniCPM-o 5.5 Realtime session, Pi tool dispatcher, local keyboard and pointer backend, and prerecorded 16 kHz PCM16 mono instruction. There is no transcript, M4 planner, OCR, DOM, scripted solution or model retry. Both conditions advertise an identical set of low-level tools. Only B attaches a fresh scoped AX read to each post-action receipt when available. Earlier B runs through `5824806` also offered a separate `observe` tool. This change affects comparisons across versions. C cannot request or receive AX data. Count both reads and delivered observations separately. Opening a fixture and the post-session judge do not count as model actions.

## Isolation and prerequisites

Build the helpers and configure the private gateway as in [setup](setup.md). The tests change foreground windows and may move the pointer. Use a dedicated macOS test account on a single display with Screen Recording and Accessibility authorized. Close unrelated windows and dismiss notifications. Use Finder list view with filename extensions visible. Check the privacy margins on this machine before sending frames to a model. Do not use a desktop with sensitive windows. Stop the test with Ctrl+C or create a `stop` file in the run directory. The benchmark leaves test files and windows in place for inspection.

The fixture creator opens new documents, pins WindowServer IDs and owners, and stores exact title digests in a private manifest. The source document may be opened later by the model. Its title must match the host's grant. ScreenCaptureKit includes a single permitted foreground window on the main display and clips it to fixed margins. Those margins are specific to the tested layout. The model never receives the manifest or an annotated screenshot. A transition to an unrecognized window is masked. Continued masking closes the session. Only a new isolated draft accepts text. `next_window` emits Command–backtick. `switch_app` emits Command–Tab with one or two Tab presses chosen by the model. Neither takes a window name. The crop is mapped to normalized coordinates from 0 to 1000 on each axis. Pointer actions check the actual hit window with AppKit and use a [DSH-derived event factory](../third_party/deepseek-harness/README.md). Global shortcuts may switch foreground apps. Subsequent input still requires an authorized window. This is a test harness, not an unrestricted desktop agent.

## Reproduction

Record the same instruction once for both conditions. The two original Mandarin tasks are

- `excerpt` — 帮我打开访达文件夹里唯一的文本文件，把里面的领取码摘录到空白文稿里，只写六位数字。
- `three` — 请把访达文件夹里唯一的文件名和 Safari 网页上的标记一起写进文本编辑。文件名要保留扩展名，放在前面，中间用一个空格隔开。只写这两项。

```sh
mkdir -p experiments
run="$PWD/experiments/vision-$(date +%s)"
mkdir "$run"
for n in 1 2 3 4 5; do
  for group in C B; do
    node scripts/smoke-pixels.cjs --group "$group" --task excerpt \
      --wav "$HOME/excerpt.wav" --out "$run/$group$n"
  done
done
python3 -B scripts/score-pixels.py "$run"/[BC][1-5]
```

Keep all failed runs. The runner exits nonzero on failure. If using an exit-on-error shell, catch failures per trial so the comparison retains all attempts. Change the task and WAV together for the second comparison. The scripts retain synthetic labels, tool calls, speech replies and timing data locally. Do not commit raw logs. The scorer uses the generated fixtures to check the independent judge. If measuring a separate local bridge, record its before/after counters using the [AX scoring convention](computer.md). Missing counters are reported as unknown.

## Interpreting evidence

- VideoToolbox encodes real window frames as H.264. The WebRTC gateway acknowledges a decoded frame per scheduled slot. The Realtime endpoint separately acknowledges image inputs. Count masked, repeated and accepted slots separately. A changing capture serial is insufficient evidence of a visible action.
- First window change is the first received unmasked slot from a different authorized window after a submitted input. It includes capture, transport and sampling. Frame age measures local capture report to returned slot, excluding time in ScreenCaptureKit and model processing. Timings use the scheduled end of the WAV after a one-second lead-in.
- The controller only reports dispatch. After the model connection closes, the judge reads the foreground draft through AX. A later disk comparison is reported separately. A spoken number, a successful event post or a model finish request cannot establish completion.
- A/B comparisons also change the task transcript and tool set. Report separately from the older [neutral-video AX checks](computer.md). Microphone trials require a person present and are a separate condition.

## Audit fields

Each input submission links to its local window frame and Pi call. The scorer rejects missing or stale frame evidence, mismatched model tool results, an AX payload in C, or a successful write without the required source views. The scorer reports model calls, acknowledgments, later calls, window transitions, AX returns and final verification separately. A rejected shortcut counts as a call even when no input reached macOS.

If you collect a companion `RUN.source` file with one SHA-256 and filename per line for the build and input, the scorer groups by the ordered hashes. Record the same file set in the same order for every run. Otherwise separate different builds manually.

### Isolate protocol and tool scheduling

A synthetic two-call check uses the same Pi dispatcher, realtime adapter and WebRTC transport, with neutral frames and no desktop input. Record the instruction “先调用查询工具，拿到随机数字，再调用提交工具，把刚才拿到的数字提交。请直接操作，不要说话。” as a 16 kHz mono PCM16 WAV. Run with `--delay 15`, `650` or `1500` to vary the local response delay in milliseconds.

```sh
node scripts/probe-continuation.cjs --wav "$HOME/probe.wav" --delay 650
```

The probe generates a random six-digit value after the first request. Only its tool reply contains the value. Success requires a second model call returning the value exactly, in event order after the first acknowledgment, both replies consumed and a clean drain. An acknowledgment on its own establishes transport state only. A second call can arrive in the same millisecond. The scorer uses log order for event ordering and timestamps for elapsed time.

### Following up after desktop actions

The existing Pi and native event paths remain the only dispatch path. The desktop controller keeps streaming frames and audio while it waits for a post-action frame. It allows extra time for a double-click to open a window. A window-switch shortcut requires evidence of a new window. If the first action is a single click, the controller can wait up to 3.4 seconds for the matching `response.done` before returning the result. For other actions that change the window, the limit is 1.5 seconds. A different response cannot release the wait. Only the reply waits, and the controller checks the window again before sending it. This is an experiment with a latency cost. It does not identify the end of playback. Replies describe the submitted action, whether the window changed, the unfinished task and the generic control vocabulary. No target, next action, answer or voice transcript is supplied. B can also attach a fresh AX observation.

An explicit native policy refusal before any input (exit 77 and the exact marker `not-posted`) lets the model choose again. Missing post-action video, focus loss during posting, cancellation or an uncertain event delivery stop the run. Nothing automatically replays a click, shortcut or write. An early call during the recording cannot act or exhaust the three consecutive refusal limit. The overall call and time budgets still apply.

In the scorer, `after_ack` counts runs with another call after any first receipt, including refused actions. `input_ack` counts runs with an acknowledgment for a posted input. Of those, `continued` counts a subsequent model request and `advanced` counts a subsequent request that sent input. That input could target the wrong window. Only the independent judge and required source-view evidence can establish task success.

The [upstream SGLang Omni FC guide](https://github.com/sgl-project/sglang-omni/blob/main/docs/cookbook/minicpm_o_5_5.md) describes a lock-step FC configuration and explicit prompt fields. Check the actual server handshake before using them. Our LAN build accepted native continuous audio/video and automatic tool choice, rejected `instructions`, `sglang.post_audio_instructions` and required tool choice, and advertised no proactive output. Do not infer model reasoning from these flags or a transport acknowledgment.

The helper uses balanced Command down/up events for both application and document switching, Select All and Undo. Key-up runs on exit from the chord, including cancellation, with a fresh event timestamp. A held Command flag after release stops further dispatch. Invalid coordinates, shortcut arguments and text length are reported to the model without snapping to a target or guessing the intended input. Another action requires a new model request.

Use `verified_without_finish` to find correct writes that the model did not explicitly close. A stalled control loop can leave a correct document. Check `verified_on_disk` separately after the application has had time to save. `first_type_ms` measures the first posted text input relative to the end of the recording. It does not clock application persistence.

When the foreground window changes, a new capture stamp must persist across at least 200 ms of capture time. A masked slot resets that interval. A repeated frame does not advance it. A policy denial of text input is remembered for that window stamp for this session, without storing the attempted text in the guard. Repeated writes against it do not reach the native helper. The initial click exception above does not apply to a text input or subsequent click in the same window. Inspect `receipt.ready` for elapsed wait time and whether the response was still open.

### Correlating a failed turn with the inference server

Pixel runs emit local `wire` records with a wall clock in milliseconds, session, event, response and call IDs when present, the completed unit count and acknowledged frame count. Search the authorized inference log by session ID and the event time. Keep IDs, original arguments, trial data and logs private. The correlation record only stores response output types. Neither an audio transcript nor a response summary can execute an action.

- A wire `error` with no earlier `response.function_call_arguments.done` places the rejection upstream of Pi. It cannot identify what the model generated.
- A delivered call followed by `argument.rejected` failed local argument decoding. A Pi or native refusal has its own separate evidence.
- After `conversation.item.done`, check later unit, frame, response and tool events. An acknowledged result and further speech do not establish another requested action.
- To distinguish generation from parsing, compare only the matching tool block and parser outcome, including incomplete or aborted blocks across units. A missing raw record is inconclusive. Never convert unstructured text into input or execute a recovered malformed call.

For traces with `wire` records, scoring requires a single opened and closed session, matching ordered delivery and acknowledgment IDs and no protocol or argument errors. `single_session` and `wire_aligned` are unknown for older traces. The summary omits raw identifiers. Check `server_errors`, `local_argument_errors`, `frames_after_ack` and `response_ends_after_ack` alongside application outcomes.
