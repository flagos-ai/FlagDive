# Cross-application controls

The [computer plugin](../FlagDive/plugins/computer/index.cjs) is an experimental Pi tool set for native macOS windows. It supports a Finder folder in list view, a plain text document in TextEdit and the active local HTML page in Safari. These are fixture-only adapters. There is no unrestricted desktop mode.

Build the helpers with `scripts/build-media.sh` after installing dependencies as described in [setup](setup.md). The helper requires macOS Accessibility access. Use an isolated test account and a new output directory. The smoke check launches apps, changes focus, selects a test item in offline mode and edits a new document. It leaves the windows open. The verifier checks the editor value in memory. Saving and reopening the draft are outside this check.

For the separate real-window B/C comparison, see [pixel-only and hybrid input](pixels.md).

## Check the native implementation without a model

```sh
mkdir -p experiments
node scripts/smoke-computer.cjs --out "$PWD/experiments/finder-$(date +%s)"
node scripts/smoke-computer.cjs --browser --out "$PWD/experiments/browser-$(date +%s)"
```

The script creates a folder with a single randomly named file and an empty draft. With `--browser` it also creates a local page containing a random label. The script chooses each Pi action. It reads the file name, optionally reads the label, writes the result in the draft and compares a fresh AX observation to the fixture. Report these as scripted integration checks.

## Let MiniCPM-o select actions

Use the [configured private gateway](setup.md). Supply your own 16 kHz mono PCM16 WAV and the matching Mandarin brief. For example, record the following sentence as `finder.wav`.

```sh
node scripts/smoke-computer.cjs --out "$PWD/experiments/model-$(date +%s)" \
  --wav "$HOME/finder.wav" \
  --brief '请把访达文件夹里唯一的文件名连同扩展名写入文本编辑。只写文件名，不要加其他文字。'
```

To add Safari, supply `--browser` with a recording and matching brief requesting the file name, one space, then the label from the local page. The harness opens new fixtures and checks their identity. Only model function calls can perform the task. The expected strings are kept by the verifier. The model must obtain them through observation. Neither prerecorded actions nor a separate planner are used.

This test sends the provided speech and text and the returned test elements to MiniCPM-o. WebRTC carries a neutral test plane at 10 FPS for protocol timing. It measures AX-driven control, **not visual grounding**. No screen pixels, microphone input or M4 requests are needed. Model replies remain silent. Stop with Ctrl+C or create the file `stop` in the run directory. Local logs include the sample task data.

## Optional planning experiment

The [separate review command](../scripts/review-computer.cjs) runs the same fixture with an **explicitly authorized, potentially hosted** HTTPS planner. Keep the original command as the independent control. This experiment does not change the installed panel, the Mac voice demo or upstream OSWorld runs.

Use a trusted Octopus chat-completions origin with no path or credentials in the URL. Configure `FLAGDIVE_PLANNER_ORIGIN` and a scoped `FLAGDIVE_PLANNER_KEY` in the launcher environment. Keep keys out of arguments, shell history, files in this repository and published logs. The CLI removes the key from its environment before starting helpers. No endpoint discovery, automatic provider fallback or SDK is involved.

```sh
node scripts/review-computer.cjs --out "$RUN" --browser \
  --wav "$WAV" --brief "$TRANSCRIPT" \
  --planner minimax-m4 --plan-brief "$APPROVED_SUMMARY"
```

Use a new directory for each run. Select exactly one planner, `minimax-m4` or `deepseek-v4.1-flash`. The host must approve the short synopsis separately. Only use non-sensitive test cases. It is sent verbatim along with granted target aliases, a reason and up to five action names, target aliases and success flags. The reviewer never receives the original transcript automatically, returned text, media, a tool list, filesystem paths or raw errors. An alias or synopsis can itself reveal information.

The optional `--action-only` flag on the review command selects the enhanced RTC route. Use it only with the patched gateway and model service. It requires explicit tool receipt and action-only sampling grants. Missing grants stop the trial before audio input. This bounded profile runs at 10 Hz with 1000 ms units, preserves structured receipts in proposal order, and suppresses spoken replies. Omit the flag to use the standard service. It has no effect on the separate interactive voice or robot clients.

Use `--stall-only` to keep the planner tool out of the initial capability list and limit consultation to one host-confirmed safe restart. This diagnostic option disables model-initiated planning. See [matched trial results](../bench/plan-review/README.md).

By default in the review command, MiniCPM-o can request a complex plan or report a block. A safe no-progress or loop restart can also ask for a review. One complex request and one blocked request are allowed per task, including retries. Each has a 12-second deadline. The reply can only order up to four verbatim goal fragments with a granted alias and an enumerated method. The planner has no execution handle. Pi still checks each MiniCPM-o action. A missing or malformed plan falls back to normal operation. Stop and takeover invalidate outstanding replies. Unknown writes cannot be replayed.

On recovery, the client can recheck up to three previously observed read-only windows. A changed identity or mismatched text stops recovery. Only MiniCPM-o receives the rechecked data. Hidden or oversized fragments are omitted. Each FC description stays within 512 UTF-8 bytes. This variant can change both task context and planning, so a gain over the baseline alone would not isolate the effect of a second model.

Score with the existing command below. `planner.request` counts attempts, `planner.result` reports validation, cancellation, timeout or error, and `planner.submitted` records local submission to the MiniCPM-o session. Only the final independent draft check measures task success. Report retries, model selection and provider failures even when the task is unsuccessful.

## Boundaries

- The host grants aliases for specific paths. Paths, AX handles and process identities stay local. Safari is read-only. Writes require a granted text area and replace its contents.
- Focus validates the application and document again after Stage Manager restores the window. Before a write, FlagDive checks the foreground app, window, observed element and previous value. A separate AX request verifies the effect.
- Tool dispatch is serialized. A stale reference, unexpected document, missing permission or unverified write cannot authorize another edit. Ambiguous outcomes require inspection. Task progress is held in memory.
- The first pilot runs cover a single file, a single draft and a local static page. They do not establish reliability on unfamiliar software or live web content.

## Scoring and model groups

Use one new directory per attempt. Keep failed trials and record the exact revision of the client, input hashes, native helper and gateway. Run at least five times per task, input type and group. The Phase 1 runner uses MiniCPM-o only and has no delegation switch. The [private planning adapter](local-planning.md) is reserved for Phase 2. An offline test of that adapter does not count as a dual-model run.

```sh
python3 -B scripts/score-computer.py experiments/series/run[1-5]
```

The scorer checks the random source values, model calls, Pi dispatch, one verified write and a separate AX readback. It reports a later byte comparison with Draft.txt separately because TextEdit may autosave. An autosave cannot establish when a write occurred or whether the model issued a save command. The speech clock excludes one second of pre-roll. A focus receipt can refer to an already visible window. It does not measure the first visible change. Video FPS does not measure tool frequency.

Two groups of five Finder to TextEdit trials used the same recorded input and text with a different file name each time. Before adding task state to observations, two passed. All three misses stalled after focus. With the new receipts five passed. The mean time from scheduled end of speech to the first successful tool receipt was 1.348 s and 1.366 s respectively. This is a small development comparison on one Mac, not a general success rate.

A separate five-trial group added a local Safari label to the task. Three passed, including one recovery from a hidden-window rejection. One stalled after reading the file name. One ended with a server-side invalid call. Mean latency to the first successful tool receipt was 2.395 s across all five. Independent AX checks and subsequent disk comparisons agreed on the three successes after focus moved away from the editor. This pilot used no specialized app plugin, live screen pixels or secondary model.

## Phase 1 tasks and recovery

[Current acceptance criteria](phase-1.md) keep delegation disabled. An early request waits for the final speech unit. Only one extra non-writing observation or focus request may wait for a busy device. The scheduler rechecks foreground identity and content before dispatching a deferred request. A write cannot queue behind another device action. Every transition carries a task, revision, step and action identifier.

To run a fresh text extraction, record a Mandarin brief matching the example below. The test creates one fresh text source in Finder and a blank draft. The model has to observe the Finder row, open the allowed source, select the requested information from three shuffled lines and write the draft. The native helper checks the source twice. Text comes from the TextEdit accessibility tree. The host retains the complete small source in memory for the task. No filename, field value or row position is put in the initial prompt.

```sh
node scripts/smoke-computer.cjs --excerpt --out "$PWD/experiments/excerpt-$(date +%s)" \
  --wav "$HOME/excerpt.wav" \
  --brief '帮我打开访达文件夹里唯一的文本文件，把里面的领取码摘录到空白文稿里，只写六位数字。'
```

Two consecutive failures, three identical observations, prolonged inactivity or an invalid service call can end an attempt. With no submitted edit or uncertain action, the test can recheck the foreground and issue one new model turn. This replays the original test recording. If the source has already been opened, the model gets the verified text and loses the open tool. A retry is a separate attempt within one recorded trial. If the document changes or a write may already have taken effect, the task stops for inspection. Never treat the desktop trial as successful based on speech alone.

To test cancellation, use the file-name recording above. This supervisor sends SIGINT to its own child after a real successful focus on the blank draft. It checks the editor twice, approximately 0.5 and 3 seconds later, and reads the file independently. It never writes into the document. The measured interval includes signal delivery and observer polling. It is not microphone or speaker latency.

```sh
node scripts/stop-computer.cjs --out "$PWD/experiments/stop-$(date +%s)" \
  --wav "$HOME/finder.wav" \
  --brief '请看访达文件夹，把里面唯一的文件名连同扩展名写入文本编辑。只写文件名，不要加其他文字。'
```

Keep the generated event logs and fixture contents local. They include the model transcript, visible test text and tool arguments. Publish only sanitized aggregate results.

## Partial edits and reusable native code

Use `--replace` with a recording asking to change 待确认 to 已确认 in a new TextEdit fixture. Add `--browser` with a matching recording asking to replace 待填写 with the whole label shown on the local Safari page. The draft contains randomized data, an emoji and a randomly placed field. Only the verifier knows the expected output. The model must read the editor, identify the original text and issue a scoped replacement. Full-document writes are disabled in this mode.

The [pinned MIT-licensed components from DeepSeek Harness](../third_party/deepseek-harness/README.md) supply UTF-16 selection, AX child range recovery and input idle timing. Optional adjacent prefix and suffix can distinguish repeated matches. Ambiguous ranges fail before editing. On a failed AX child list read, the helper budgets 12 extra requests per traversal and preserves the indices of missing children. Incomplete positional information is discarded. Recent HID activity (450 ms) blocks activation and editing. This guard cannot undo an operation the app already accepted.

The smoke runner shares one AX helper over private pipes for the duration of one task. Window grants and observations are rechecked on every request. Cancellation, timeout and transport loss retire the helper without replaying pending input. A one-shot invocation is still available to independent verifiers.
