# Real-window computer benchmark

This macOS experiment measures the difference between a model that can only see window pixels (C) and one also offered a scoped AX observation (B). Both use the same MiniCPM-o 5.5 Realtime session, Pi tool dispatcher, local keyboard and pointer backend, and prerecorded 16 kHz PCM16 mono instruction. There is no transcript, M4 planner, OCR, DOM, scripted solution or model reconnect. A recorded run can opt into one in-session audio replay with `--recover`. Both conditions advertise an identical set of low-level tools. Only B attaches a scoped AX read to post-action receipts when available. When the model switches away from a window with no remembered text, B can also read the authorized view before posting the key. The live frame and capture epoch are rechecked after the read. B can carry the last two scoped observations across switches (up to 128 characters per observation). Earlier B runs through `5824806` also offered a separate `observe` tool. This change affects comparisons across versions. C cannot request or receive AX data. Count both reads and delivered observations separately. Opening a fixture and the post-session judge do not count as model actions.

## B+ scoped AX comparison

B+ adds a separate, opt-in set of named window tools on the same video and audio clock. Use `--group B+`. The [scoped profile](../FlagDive/plugins/computer/scoped.cjs) binds the existing Computer plugin to Pi. It does not start a second model or worker service. The model sees granted aliases and available operations. The host chooses permissions when it creates the fixtures. The browser grant and the permission to open a text file vary between tasks. This can reveal which capabilities are available. Neither the expected text nor the instruction transcript appears in tool descriptions.

- `focus(target)` reads the current authorized window and, if different, raises the exact requested window. The host checks the process, document, native window and settled video. Reading an already active window counts as a tool call but does not count as a physical switch.
- `open_text(id)` opens a granted local text file selected by the model using a visible name, a previously returned row number or the explicit selector `only` for a single AX row. The helper verifies the opened document twice. The model receives its text and chooses what to extract.
- `type(target, text)` requests a bounded group of focus, input and readback. If the target needs raising, the executor waits for fresh video of that window before entering the model's exact string into a single blank authorized editor. It checks the native value after the edit. A failure with an uncertain effect terminates dispatch. Successful readback and server acknowledgment end this single-write benchmark. This is a controller stop, distinct from a model finish call.

The scoped history retains up to four visible text excerpts of 128 characters each. [Adapted LivePilot and SkydiveLight routines](../third_party/desktop-feedback/README.md) track repeated transitions and consumed feedback. The native helper uses the existing [DSH components](../third_party/deepseek-harness/README.md). The media loop never waits for a native request. No separate OCR, HTTP planner or background policy model is used.

Use `--auditDisk` identically in all arms to measure deferred autosave. After disconnecting, the judge reads the draft, records a byte comparison, then returns to the test folder if the draft was in front. It checks the bytes again after 1.5 seconds and records both booleans in `disk.json`. It does not send a save command or modify the document. The scorer requires the second check and the current bytes to match. Report pre-switch results separately. An AX readback alone cannot pass.

## Isolation and prerequisites

Build the helpers and configure the private gateway as in [setup](setup.md). The tests change foreground windows and may move the pointer. Use a dedicated macOS test account on a single display with Screen Recording and Accessibility authorized. Close unrelated windows and dismiss notifications. Use Finder list view with filename extensions visible. Check the privacy margins on this machine before sending frames to a model. Do not use a desktop with sensitive windows. Stop the test with Ctrl+C or create a `stop` file in the run directory. The benchmark leaves test files and windows in place for inspection.

The fixture creator opens new documents, pins WindowServer IDs and owners, and stores exact title digests in a private manifest. The source document may be opened later by the model. Its title must match the host's grant. ScreenCaptureKit includes a single permitted foreground window on the main display and clips it to fixed margins. Those margins are specific to the tested layout. The model never receives the manifest or an annotated screenshot. A transition to an unrecognized window is masked. Continued masking closes the session. Only a new isolated draft accepts text. `next_window` emits Command–backtick. `switch_app` emits Command–Tab with one Tab press by default. The model can request two Tab presses to skip the most recent app. Neither takes a window name. The crop is mapped to normalized coordinates from 0 to 1000 on each axis. Pointer actions check the actual hit window with AppKit and use a [DSH-derived event factory](../third_party/deepseek-harness/README.md). Global shortcuts may switch foreground apps. Subsequent input still requires an authorized window. This is a test harness, not an unrestricted desktop agent.

### macOS input ownership

The B and C low-level writer pins a digest of Quartz HID event counters
when the host binds each numbered window. The helper checks every binding
before it posts, between chord members or clicks, and at the end. A new
frame, elapsed quiet period or title-only source grant cannot rearm a
retired task. Generate new grants with the same build of `SurfaceRTC`.
Existing manifests without input stamps cannot authorize an input.

The writer posts its own events at the session tap. On the test Mac,
posting shortcuts at the HID tap incremented the very counters used to
detect takeover. No event monitor, typed text, pointer coordinates or
individual counter values are needed to compute the local digest. It
does not enter the video or model prompt.

The controller stops on `inputChanged`, `modifierHeld` or
`missingBinding`. An intervening event may have happened after part of
a chord. Finish balancing pressed keys, close the session and leave the
outcome unverified. A held modifier at startup belongs to the operator.
The writer does not try to clear it.

This only detects changes visible to the selected HID counters. A remote
client posting at a higher tap, a programmatic focus change and key
autorepeat may be invisible. The check and the event post are not atomic.
The scoped B+ AX path uses a different writer.

### Reproduce the isolated input check

Use an idle test desktop. This opt-in check changes foreground windows
and writes random markers in new TextEdit documents. Build the reference
helper at `3226871` in another checkout and the current helpers here.

```sh
scripts/build-media.sh
python3 tests/mac_input.py --reference "$BASE/.build/SurfaceRTC" \
  --out "$NEW_PRIVATE_DIRECTORY" --pairs 20
```

The runner alternates order. Each arm binds a fresh window, obtains a
stamp from ScreenCaptureKit, types a marker, selects all and replaces
the marker. The reference helper sends a separate Command-A at the HID
tap. After 700 ms of quiet the driver attempts the stale replacement.
AX independently checks the field and saves only the recognized test
text for cleanup. The save is not credited to the driver. A cleanup
failure stops the run before another window opens.

On a Mac mini, the [40 per-window results](../benchmarks/mac-input.csv)
used fresh 12-digit markers. Both writers passed the initial entry and
select-all replacement in 20/20 windows. After the simulated intervention,
the reference replaced the text in 20/20 and the checked writer preserved
it in 20/20. All 40 fixture windows closed. Nearest-rank P50/P95 from
launching the final writer to its exit were 195/214 ms for execution and
106/115 ms for refusal. Those intervals exclude the quiet period and
measure different outcomes. They do not measure time to hear or block a
human interruption.

Keep the setup failures separate. A burst of capture requests failed
to obtain a frame during warm-up. A lowercase hexadecimal probe triggered
a TextEdit capitalization suggestion. AX reported 12 characters while
the file was still empty and the extra windows prevented another key.
The operator cleared the suggestion in that test document before cleanup.
The numeric check deliberately isolates HID behavior. It does not resolve
text-service popovers or verify model decisions.

For a separate switching control, run
`python3 tests/mac_input.py --switches 20 --out "$OTHER_PRIVATE_DIRECTORY"`.
It opens one Finder window and one TextEdit document in randomized order.
Before sending Command-Tab, it rejects the other window's stamp in a
non-posting preflight and obtains a current stamp from the isolated
capture helper. The original grants stay fixed.

The [scripted sequence](../benchmarks/mac-switch.csv) had 20/20 correct
foreground bindings and 20/20 rejected stale preflights. Nearest-rank
P50/P95 from launching the switch to confirming the expected binding were
861/886 ms, including the polling interval. This is one continuous run
with no model, speech or network. A preliminary probe using initial
geometry stopped at the second foreground preflight after one successful
switch. The error detail was unavailable. A four-switch diagnostic and
a separate 20-switch probe passed. Keep these outside the main sequence.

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

Use the same `--recover` setting for all runs in a batch. Keep all failed runs. The runner exits nonzero on failure. If using an exit-on-error shell, catch failures per trial so the comparison retains all attempts. Change the task and WAV together for the second comparison. The scripts retain synthetic labels, tool calls, speech replies and timing data locally. Do not commit raw logs. The scorer uses the generated fixtures to check the independent judge. If measuring a separate local bridge, record its before/after counters using the [AX scoring convention](computer.md). Missing counters are reported as unknown.

## Interpreting evidence

- VideoToolbox encodes real window frames as H.264. The WebRTC gateway acknowledges a decoded frame per scheduled slot. The Realtime endpoint separately acknowledges image inputs. Count masked, repeated and accepted slots separately. A changing capture serial is insufficient evidence of a visible action.
- First window change is the first received unmasked slot from a different authorized window after a submitted input. It includes capture, transport and sampling. Frame age measures local capture report to returned slot, excluding time in ScreenCaptureKit and model processing. For runs with `speech.end`, use the recorded dispatch time of the last speech packet plus its unpadded duration. Older runs use the scheduled end of the WAV after a one-second lead-in. Report `speech_pause_ms` separately. It includes all delays since stream start, including during lead-in.
- `rtp_rate` measures decoded frames at the gateway. `rate` measures selected image slots per wall second using the corresponding gateway capture times. Both exclude setup. A 10-frame model unit can take more than one wall second.
- The controller only reports dispatch. After the model connection closes, the judge reads the foreground draft through AX. A later disk comparison is reported separately. A spoken number, a successful event post or a model finish request cannot establish completion.
- A/B comparisons also change the task transcript and tool set. Report separately from the older [neutral-video AX checks](computer.md). Microphone trials require a person present and are a separate condition.

## Audit fields

Each input submission links to its local window frame and Pi call. The scorer rejects missing or stale frame evidence, mismatched model tool results, an AX payload in C, or a successful write without the required source views. The scorer reports model calls, acknowledgments, later calls, window transitions, AX returns and final verification separately. A rejected shortcut counts as a call even when no input reached macOS.

If you collect a companion `RUN.source` file with one SHA-256 and filename per line for the build and input, the scorer groups by the ordered hashes. Record the same file set in the same order for every run. Otherwise separate different builds manually.

### Isolate protocol and tool scheduling

A synthetic two-call check uses the same Pi dispatcher, realtime adapter and WebRTC transport, with neutral frames and no desktop input. Record the instruction “先调用查询工具，拿到随机数字，再调用提交工具，把刚才拿到的数字提交。请直接操作，不要说话。” as a 16 kHz mono PCM16 WAV. Run with `--delay 15`, `650` or `1500` to vary the local response delay in milliseconds.

```sh
node scripts/probe-continuation.cjs --wav "$HOME/probe.wav" --delay 650
node scripts/probe-continuation.cjs --wav "$HOME/probe.wav" --delay 650 --lockstep
```

The probe generates a random six-digit value after the first request. Only its tool reply contains the value. Success requires a second model call returning the value exactly, in event order after the first acknowledgment, both replies consumed and a clean drain. An acknowledgment on its own establishes transport state only. A second call can arrive in the same millisecond. The scorer uses log order for event ordering and timestamps for elapsed time.

### Continuous action loop

The current pixel benchmark keeps the PCM clock running every 20 ms, with a video slot every five packets. One Pi executor can post an input. Calls during speech or a pending action cannot queue a future write. The last delivered slot and latest local capture must agree on window stamp and capture epoch, both under 500 ms old. Result preparation waits for settled video and an optional scoped AX read without blocking the media loop.

The model can see the last four action names and switch outcomes. The host retains six recent navigation steps to detect loops, warns on immediate reversals and rejects repeated clicks or double-clicks at an unchanged target. It does not pick a replacement action. A switch within an app and switching between apps remain distinct model choices. C has no AX data, including in its history. Only the isolated, recorded benchmark uses these rules.

In either arm the model may include a short `note` in `switch_app` or `next_window`. A note is single-line text limited to 64 UTF-16 units. Pi validates the tool call. The keyboard backend receives only the shortcut and local authorization stamp. Following an observed window change, the controller stores the note under the departing window and includes the last two notes from distinct views in later receipts. Notes are untrusted data. They never become an action, an argument to a later action or a replacement for a fresh model call. The controller discards them at session end. Raw local test logs contain the original model calls and receipts.

The scorer reconstructs each returned note from the logged model call, actual input and changed window. It rejects notes without a matching provenance. Note counts measure memory use, not accuracy. Report `first_call_error` separately from all no-call trials. A session that ends with only speech also fails the task.

The optional `--recover` flag allows one replay of the original recording after more than 12 units without progress. The model must decide again. Replay requires a current matching window and epoch, enough remaining budget, no edit and no pending result. It runs in the same session with uninterrupted video. No synthetic user phrase, unrequested function result or instruction transcript is inserted. A scope change during replay closes the session. Early refusals have a separate cap of 20. Post-speech calls are limited to 12 across both attempts. Three consecutive execution refusals, uncertain delivery, cancellation, transport errors and the media deadline can end a run. Replay does not restart a failed server.

Count each fresh fixture once. The primary score is `verified_on_disk` divided by all attempts, requiring both the independent draft judge and an exact disk match. Report `first_pass`, `replayed` and `recovered` separately. The end of the original instruction remains the latency origin even if a replay occurs. Report the window and receipt history separately from completion.

### Recorded lock-step reference

The [previous benchmark](fc-comparison.md) used Pi and the existing native input backend. It followed the [SGLang-Omni FC example](https://github.com/sgl-project/sglang-omni/blob/main/docs/cookbook/minicpm_o_5_5.md) for unit ordering. It keeps the negotiated native session and the gateway's existing audio and video format.

1. Submit one second of 16 kHz PCM in 20 ms packets and ten sampled video slots. Keep capturing live H.264 over RTP during every barrier.
2. Only a complete, declared tool call can enter Pi. Before posting, match the last delivered slot (up to 1 s old) to a local capture under 500 ms old by authorized window stamp and capture epoch. The native helper rechecks the actual target.
3. Observe the post-action capture locally. A switch requires a new window. A double-click may take longer to open one. Waiting for a new model slot here would deadlock. B can include a scoped AX read. Keep whole entries and cap the serialized receipt at 3,000 characters.
4. Send the result with the original call ID without waiting for speech to finish. Start the next unit once all results have been sent and `sglang.unit.done` has arrived. The following unit can consume the result. Waiting for `conversation.item.done` before sending that unit can deadlock. Stop on an eight-second boundary timeout. Inspect `fc.boundary`, `input.observed`, `tool_result` and `tool.applied` separately.

Only the historical reference and a probe with `--lockstep` use the barrier. The live microphone clock is unchanged. The previous [continuous build](https://github.com/flagos-ai/FlagDive/commit/458044de57b86961f20d0b2b62f30127199b95ff) could hold the initial click reply for 3.4 seconds while speech continued. This comparison also changes the descriptions and result text, so it cannot isolate timing as the sole cause of a change.

### Common safeguards and evidence

The [LivePilot design](https://github.com/OpenBMB/CPM-o-Desktop/blob/main/docs/livepilot-cua.md) informed the short feedback and repeated-action checks. FlagDive refuses the same consecutive single click at the same position in an unchanged window. Only the model can choose another action. This narrow guard cannot detect every loop or distinguish every intentional repeat. There is no second agent, background planner or injected reminder.

An explicit native policy refusal before any input (exit 77 and the exact marker `not-posted`) lets the model choose again. Missing post-action video, focus loss during posting, cancellation or an uncertain event delivery stop the run. Nothing automatically replays a click, shortcut or write. An early call during the recording cannot act or exhaust the three consecutive refusal limit. The early-call and wall-clock limits still apply.

In the scorer, `after_ack` counts runs with another call after any first receipt, including refused actions. `input_ack` counts runs with an acknowledgment for a posted input. Of those, `continued` counts a subsequent model request and `advanced` counts a subsequent request that sent input. That input could target the wrong window. For `confirmed_pairs` both posts must also have matching post-input window evidence in the sampled video and acknowledged results. This still counts an unchanged window. Report correct destination windows and final writes separately. Only the independent judge and required source-view evidence can establish task success.

The [upstream SGLang Omni FC guide](https://github.com/sgl-project/sglang-omni/blob/main/docs/cookbook/minicpm_o_5_5.md) describes a lock-step FC configuration and explicit prompt fields. Check the actual server handshake before using them. Our LAN build accepted native continuous audio/video and automatic tool choice, rejected `instructions`, `sglang.post_audio_instructions`, a per-session `sglang.sampling.duplex_protocol` override and required tool choice, and advertised no proactive output. Do not infer model reasoning from these flags or a transport acknowledgment.

The helper uses balanced Command down/up events for both application and document switching, Select All and Undo. Key-up runs on exit from the chord, including cancellation, with a fresh event timestamp. A held Command flag after release stops further dispatch. Invalid coordinates, shortcut arguments and text length are reported to the model without snapping to a target or guessing the intended input. Another action requires a new model request.

Use `verified_without_finish` to find correct writes that the model did not explicitly close. A stalled control loop can leave a correct document. Check `verified_on_disk` separately after the application has had time to save. `first_type_ms` measures the first posted text input relative to the end of the recording. It does not clock application persistence.

When the foreground window changes, a new capture stamp must persist across at least 200 ms of capture time. A masked slot resets that interval. A repeated frame does not advance it. A policy denial of text input is remembered for that window stamp for this session, without storing the attempted text in the guard. Repeated writes against it do not reach the native helper. Inspect `receipt.ready.observed_ms` for the time between posting and preparing the result, including any AX read.

### Correlating a failed turn with the inference server

Pixel runs emit local `wire` records with a wall clock in milliseconds, session, event, response and call IDs when present, the completed unit count and acknowledged frame count. Search the authorized inference log by session ID and the event time. Keep IDs, original arguments, trial data and logs private. The correlation record only stores response output types. Neither an audio transcript nor a response summary can execute an action.

- A wire `error` with no earlier `response.function_call_arguments.done` places the rejection upstream of Pi. It cannot identify what the model generated.
- A delivered call followed by `argument.rejected` failed local argument decoding. A Pi or native refusal has its own separate evidence.
- After `conversation.item.done`, check later unit, frame, response and tool events. An acknowledged result and further speech do not establish another requested action.
- To distinguish generation from parsing, compare only the matching tool block and parser outcome, including incomplete or aborted blocks across units. A missing raw record is inconclusive. Never convert unstructured text into input or execute a recovered malformed call.

For traces with `wire` records, scoring requires a single opened and closed session, matching ordered delivery and acknowledgment IDs and no protocol or argument errors. `single_session` and `wire_aligned` are unknown for older traces. The summary omits raw identifiers. Check `server_errors`, `local_argument_errors`, `frames_after_ack` and `response_ends_after_ack` alongside application outcomes.

### Follow-up to the three-arm run

[Thirty attempts](scoped-comparison.md) showed that some correct drafts were saved after the post-switch sample. Subsequent runs with `--auditDisk` retain the original `completed` result and also report `write_window_match`. For a verified draft, the independent judge can continue checking the file until 20 seconds after the first posted text input. A late judge cannot extend this deadline. The new check requires a matching first-write timestamp, an in-window byte match and matching bytes at scoring time. A missing measurement is unknown. Report the number measured and use every attempted task as the denominator for task completion. Neither check ever repeats a write. The CLI exit status still reflects the original audit.

In the B+ follow-up, the first call during the initial instruction can read the already active authorized window. An input or a foreground change is forbidden on that path. The early-read guard does not apply to replay, which still blocks all input. Receipts describe available operations using observed and unobserved grants. The model chooses the next action. The client neither fabricates a new call nor repeats a previous edit when the endpoint goes quiet.

The separate follow-up B+ excerpt reached an early read 6.21 seconds before the recording ended. Opening the file while speaking was blocked. The model recovered after replay and supplied the correct text 30.63 seconds after the original instruction. All 400 slots and five receipts were acknowledged. This attempt missed both disk deadlines. A later read matched the expected bytes and the file timestamp was about 32.93 seconds after the input. No edit was replayed and the M4 request count did not change. The `disk_at_rescore` field exposes current bytes independently of both deadlines. Never count a later match as an on-time pass.
