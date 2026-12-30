# Cross-application controls

The [computer plugin](../FlagDive/plugins/computer/index.cjs) is an experimental Pi tool set for native macOS windows. It supports a Finder folder in list view, a plain text document in TextEdit and the active local HTML page in Safari. These are fixture-only adapters. There is no unrestricted desktop mode.

Build the helpers with `scripts/build-media.sh` after installing dependencies as described in [setup](setup.md). The helper requires macOS Accessibility access. Use an isolated test account and a new output directory. The smoke check launches apps, changes focus, selects a test item in offline mode and edits a new document. It leaves the windows open. The verifier checks the editor value in memory. Saving and reopening the draft are outside this check.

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

## Boundaries

- The host grants aliases for specific paths. Paths, AX handles and process identities stay local. Safari is read-only. Writes require a granted text area and replace its contents.
- Focus validates the application and document again after Stage Manager restores the window. Before a write, FlagDive checks the foreground app, window, observed element and previous value. A separate AX request verifies the effect.
- Tool dispatch is serialized. A stale reference, unexpected document, missing permission or unverified write cannot authorize another edit. Ambiguous outcomes require inspection. Task progress is held in memory.
- The first pilot runs cover a single file, a single draft and a local static page. They do not establish reliability on unfamiliar software or live web content.

## Scoring and model groups

Use one new directory per attempt. Keep failed trials and record the exact revision of the client, input hashes, native helper and gateway. Run at least five times per task, input type and group. The default group uses only MiniCPM-o. The optional [private planning adapter](local-planning.md) requires a separately verified backend. An offline test of that adapter does not count as a dual-model run.

```sh
python3 -B scripts/score-computer.py experiments/series/run[1-5]
```

The scorer checks the random source values, model calls, Pi dispatch, one verified write and a separate AX readback. It reports a later byte comparison with Draft.txt separately because TextEdit may autosave. An autosave cannot establish when a write occurred or whether the model issued a save command. The speech clock excludes one second of pre-roll. A focus receipt can refer to an already visible window. It does not measure the first visible change. Video FPS does not measure tool frequency.

Two groups of five Finder to TextEdit trials used the same recorded input and text with a different file name each time. Before adding task state to observations, two passed. All three misses stalled after focus. With the new receipts five passed. The mean time from scheduled end of speech to the first successful tool receipt was 1.348 s and 1.366 s respectively. This is a small development comparison on one Mac, not a general success rate.

A separate five-trial group added a local Safari label to the task. Three passed, including one recovery from a hidden-window rejection. One stalled after reading the file name. One ended with a server-side invalid call. Mean latency to the first successful tool receipt was 2.395 s across all five. Independent AX checks and subsequent disk comparisons agreed on the three successes after focus moved away from the editor. This pilot used no specialized app plugin, live screen pixels or secondary model.
