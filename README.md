<h1 align="center">FlagDive</h1>

<p align="center"><strong>An open-source, privately deployable computer use agent for real-time speech, vision and native desktop actions.</strong></p>

<p align="center">
  <a href="https://github.com/flagos-ai/FlagDive/actions/workflows/checks.yml"><img alt="Offline checks" src="https://github.com/flagos-ai/FlagDive/actions/workflows/checks.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-237a57"></a>
  <img alt="macOS on Apple silicon" src="https://img.shields.io/badge/macOS-Apple%20silicon-24292f">
  <img alt="Development preview" src="https://img.shields.io/badge/status-development-orange">
</p>

<p align="center">
  English · <a href="README.zh-CN.md">简体中文</a> · <a href="#quick-start">Quick start</a> · <a href="#the-flagos-stack">Architecture</a> · <a href="#what-we-measured">Results</a> · <a href="docs/english.md">Setup guide</a>
</p>

FlagDive operates existing macOS applications. The current experiments cover moving data between windows, editing documents and interrupting an ongoing task. Keynote is a regression test for multi-step work. The [roadmap](docs/roadmap.md) prioritizes reusable cross-application controls.

[Phase 1](docs/phase-1.md) uses MiniCPM-o alone. Its benchmark has no delegation switch. [Private planning](docs/local-planning.md) is deferred until the general control tests pass and an authorized local MiniMax M4 deployment is verified.

**FlagOS provides the software stack for both inference and agent execution.** In our deployment, MiniCPM-o 5.5 interprets speech and a live window stream on a private network. The FlagDive harness on the Mac checks tool calls, operates native apps and verifies the result against the saved file.

> [!NOTE]
> **Development preview.** The most reproducible path uses recorded Mandarin speech. Live microphone use is experimental. There is no packaged release yet. The model service is deployed separately.

## What you can try

| Task | What happens on the Mac | Evidence |
| --- | --- | --- |
| [Cross-app control](docs/computer.md) | Inspect a Finder folder, read an optional local Safari page, and type into a new TextEdit document. | The offline check uses scripted Pi calls. The separate LAN test uses model-selected tools and a neutral video track. |
| [Live window comparison](docs/pixels.md) | Test low-level pointer and keyboard actions with real window video and recorded speech, with or without AX support. | No transcript or second model. The [first trials](docs/phase-1.md) opened files but stalled before entering text. |
| [Create a deck](docs/keynote.md) | MiniCPM-o chooses layouts and writes slide text. Keynote creates native objects, saves the original and exports PowerPoint. | Reopen the `.key` file and compare editable PPTX text with the model's request. |
| [Interrupt an edit](docs/live.md) | A floating voice bar shows audio activity and partial transcription. A new instruction can pause pending writes and revise the current title or body. | Check the changed field, unchanged text and any writes after cancellation. |
| [Move data between apps](docs/benchmarks.md) | Read a table in Preview or calculate a result in Calculator, then save it in a disposable TextEdit document. | An independent observer checks the file on disk. |

## Quick start

### 1. Run the offline tests

Use **Node.js 22.19.0 or later**. These tests run without a Mac, a model endpoint, screen access or a microphone.

```sh
git clone https://github.com/flagos-ai/FlagDive.git
cd FlagDive
npm ci --ignore-scripts
npm test
```

### 2. Build the Mac helpers

Use an **Apple silicon Mac**, Xcode 26 or later and Python 3.12. The hardware test encodes a neutral image. It does not capture your desktop.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r FlagDive/rtc/requirements.txt
scripts/build-media.sh
.venv/bin/python -B -m unittest discover -s tests -v
```

### 3. Connect a model and try Keynote

Follow the [English setup guide](docs/english.md) to connect a Linux LAN gateway to a compatible MiniCPM-o Realtime service. First run `node scripts/smoke-rtc.cjs`. Expect **50 accepted frames in five seconds** with silent audio and no tools enabled.

For a real run, open Keynote once, review [permissions and data sharing](#privacy-and-control), and prepare a 16 kHz mono PCM16 WAV of a short instruction. The optional text file contains the same words as the recording. Omit `--brief` for audio-only input.

```sh
node scripts/keynote.cjs --wav "$HOME/task.wav" --brief "$HOME/task.txt" \
  --out "$PWD/experiments/keynote-$(date +%s)" \
  --fullscreen --status --reopen --now
```

On success, the new directory contains `Deck.key`, `Deck.pptx`, `result.json` and `events.jsonl`. Check `ok`, `reopened` and `file_verified` before treating the run as complete. For corrections, use the [two-recording walkthrough](docs/english.md#interrupt-an-edit).

## The FlagOS stack

[![FlagDive on FlagOS, from macOS apps and the agent harness through MiniCPM-o 5.5 inference, framework adapters and core libraries to AI accelerators.](docs/assets/architecture.svg)](docs/assets/architecture.svg)

The diagram shows the [FlagOS architecture](https://docs.flagos.io/en/latest/overview.html) for desktop agents. Torch-FL, vllm-plugin-FL and sglang-plugin-FL are framework-specific integration options. The core libraries provide operators (FlagGems), compilation (FlagTree) and collective communication (FlagCX).

- **Foundation model inference.** MiniCPM-o 5.5 processes speech and window frames together. The video track targets 10 FPS. The gateway samples decoded frames against the audio clock and sends them in one-second groups.
- **Agent harness.** [FlagDive](FlagDive/solo/) owns session timing, window checks, cancellation and verification. [Pi Agent Core](FlagDive/pi/runtime.mjs) validates and dispatches the model's tool calls without starting a second model loop.
- **Native execution.** The [Keynote](FlagDive/plugins/keynote/) and [desktop](FlagDive/plugins/desktop/) plugins expose different tools. The desktop benchmark also uses local speech recognition, Apple Vision and an external CPM-o Desktop helper.

## What we measured

Selected development runs used recorded Mandarin, real apps and MiniCPM-o 5.5 as the only decision model. Each row describes a separate test.

| Experiment | Observed result | Limit |
| --- | --- | --- |
| [Six-slide Keynote export](docs/pi.md) | The Pi harness verified 3 of 3 runs with audio and a matching transcript. | The audio-only Pi trial produced no edits. The sample is too small to estimate reliability. |
| [Correct a title](docs/live.md) | The title changed, the body stayed intact and the exported deck passed verification. | Reconnecting after interruption took about 2.87 s in this run. |
| [Stop a six-slide job](docs/live.md) | Dispatch stopped 24 ms after detected speech onset. Only the first slide remained. | The player was idle. This measures cancellation of pending actions, not speaker latency. |

## Privacy and control

Only use test documents on a trusted network. A real run sends the selected window, audio and tool results to your gateway and model service. The window can include sidebar content and tab titles. Close private documents first.

Stopping blocks pending actions. An action already sent to macOS may still finish. Inspect the document before retrying. Keep raw logs, screen captures and recordings private. See the [security policy](SECURITY.md).

## Contributing

Start with the [setup guide](docs/english.md), [roadmap](docs/roadmap.md) and [contribution guide](CONTRIBUTING.md). For help, [open an issue](https://github.com/flagos-ai/FlagDive/issues) with your commit, environment, input mode and sanitized reproduction steps. Report sensitive findings through the [security policy](SECURITY.md).

[MIT](LICENSE) covers the FlagDive source. Model weights, third-party tools and system voices retain their own licenses.
