<h1 align="center"><img src="docs/assets/flagdive.svg" alt="FlagDive" width="100%"></h1>

<p align="center"><strong>Change your mind mid-task.</strong><br>
An open-source multimodal framework for real-time computer use and robot simulation.</p>

<p align="center">
  <a href="https://github.com/flagos-ai/FlagDive/actions/workflows/checks.yml"><img alt="Offline checks" src="https://github.com/flagos-ai/FlagDive/actions/workflows/checks.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-237a57"></a>
  <img alt="macOS on Apple silicon" src="https://img.shields.io/badge/macOS-Apple%20silicon-24292f">
  <img alt="Development preview" src="https://img.shields.io/badge/status-preview-6941c6">
</p>

<p align="center">
  English · <a href="README.zh-CN.md">简体中文</a> · <a href="#quick-start">Quick&nbsp;start</a> · <a href="#what-we-measured">Results</a> · <a href="#robot-use-in-simulation">RUA</a> · <a href="#the-flagos-stack">Architecture</a> · <a href="#contributing">Contribute</a>
</p>

**FlagDive** streams speech and live window video to MiniCPM-o 5.5 on your private network. The Mac client checks permissions, runs tools and verifies the result.

> “Wait, change the first title to *Before You Leave*. Keep the body and finish the deck.”

**Six slides, two corrections, 12 editable text boxes.** In a [Keynote trial with recorded Mandarin](docs/live.md), FlagDive revised the titles mid-task, finished the deck, reopened the original and verified the PowerPoint export.

- **Computer Use Agent (CUA)** runs from source on macOS. [Cross-app controls](docs/computer.md) · [Live video](docs/pixels.md) · [Phase 1](https://github.com/flagos-ai/FlagDive/issues/1)
- **Robot Use Agent (RUA)** is a simulation research track. [RUA-1 milestone](https://github.com/flagos-ai/FlagDive/milestone/6) · [Research plan](https://github.com/flagos-ai/FlagDive/issues/21)

## Quick start

**1. Run the offline tests** on Linux or macOS with Node.js 22.19.0 or later. No model, microphone or desktop permissions required.

```sh
git clone https://github.com/flagos-ai/FlagDive.git
cd FlagDive
npm ci --ignore-scripts
npm test
```

<details>
<summary><strong>2. Try Finder → TextEdit on a Mac without a model</strong></summary>

On an **Apple silicon Mac** with Xcode 26 or later and Python 3.12, build the helpers and run the media tests.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r FlagDive/rtc/requirements.txt
scripts/build-media.sh
.venv/bin/python -B -m unittest discover -s tests -v
```

Use a test account, grant Accessibility access to the process running the script and set Finder to list view. This check opens Finder and TextEdit, copies a random filename into a new draft and leaves both windows open.

```sh
mkdir -p experiments
node scripts/smoke-computer.cjs --out "$PWD/experiments/finder-$(date +%s)"
```

Look for `"verified":true` and `"model":null`. The script selects the actions and checks the draft through macOS Accessibility (AX). [Try Safari or let the model choose actions](docs/computer.md).

</details>

<a name="3-connect-a-model-and-try-keynote"></a>
<details>
<summary><strong>3. Connect a model and try Keynote</strong></summary>

This preview requires a separately deployed model service. Use a recording for reproducible tests. Live microphone input is experimental.

Follow the [setup guide](docs/english.md) to connect a Linux gateway and a compatible MiniCPM-o Realtime service. Run `node scripts/smoke-rtc.cjs` first. Expect 50 accepted frames in five seconds with silent audio and a neutral image.

Review [privacy and control](#privacy-and-control), open Keynote once and grant the permissions in the guide. Prepare a 1–45 second instruction in `$HOME/task.wav` (16 kHz, mono, 16-bit PCM) and a matching transcript in `$HOME/task.txt`. Omit `--brief` and its path for audio alone.

```sh
node scripts/keynote.cjs --wav "$HOME/task.wav" --brief "$HOME/task.txt" \
  --out "$PWD/experiments/keynote-$(date +%s)" \
  --fullscreen --status --reopen --now
```

Check `Deck.key` and `Deck.pptx` in the output directory. In `result.json`, look for `ok`, `reopened` and `file_verified` all set to `true`. To change an instruction mid-task, follow the [two-recording walkthrough](docs/english.md#interrupt-an-edit).

</details>

## What we measured

These small trials used recorded Mandarin. [Phase 1](docs/phase-1.md) uses MiniCPM-o 5.5 as the sole decision model, with MiniMax M4 disabled.

| Experiment | Observed outcome | Conditions |
| --- | --- | --- |
| [Finder + Safari → TextEdit](docs/phase-1.md) | 5/5 first attempts matched the expected text on disk. | The model received macOS Accessibility (AX) observations and a transcript. The video was a neutral image. |
| [Live window video](docs/continuous-comparison.md) | 3/20 verified files, including one after audio replay. All three were excerpt tasks. | No transcript. The three-app task failed in all 10 attempts across the pixel-only and AX-assisted groups. |
| [Six-slide Keynote export](docs/pi.md) | 3/3 verified exports with a transcript. The audio-only trial produced no edits. | Live window video and Pi tool dispatch. |
| [Two corrections in one deck](docs/live.md) | Both corrections blocked old tool dispatch in 22 ms. Title readback took 4.006 s and 4.194 s after speech ended. | One successful retry after a window binding fix. Speaker latency was untested. |

[Linux desktop trials](scripts/x11/README.md) · [Skydive-Arena](benchmarks/arena-run.md) · [OSWorld-Verified](benchmarks/verified.md) · [Evaluation protocol](benchmarks/README.md)

## Robot use in simulation

“Send this one to C.” “Change that to B.” In [12 simulated sorting trials](docs/rua.md#repeated-spoken-corrections), MiniCPM-o 5.5 handled one or two synthesized Mandarin corrections while the arm held the red parcel. The simulator verified that red reached the last requested bin and blue still reached A in all 12 trials.

- **[This parcel or the next one?](docs/rua.md#this-parcel-or-the-next-one)** The revised listener handled all 11 spoken corrections it received in 12 tasks. One task stopped before speech. A separate [three-order test](docs/rua.md#redirecting-a-numbered-order) checks whether redirecting order 3 leaves order 2 intact.
- **Build** the [action interface](https://github.com/flagos-ai/FlagDive/issues/22) and [simulation plugin](https://github.com/flagos-ai/FlagDive/issues/23).
- **Evaluate** [visual manipulation](https://github.com/flagos-ai/FlagDive/issues/24) and [spoken corrections](https://github.com/flagos-ai/FlagDive/issues/25) against independent checks of the final bin.
- **Compare [keyboard and mouse with native tools](docs/rua.md#matched-inputs)**. On 12 shared targets, both paths delivered 12/12 with local centering and 2/12 when replaying the raw model points. A fixed controller handled the individual movements.
- **Let [the model choose every action](docs/rua.md#pick-and-place-skills)**. On those same 12 requests, MiniCPM-o delivered 0 with browser inputs, 7 with native tools and 5 with `pick` and `place`. Local centering brought the skill result to 8/12. Each successful skill trial took two model decisions.
- **Try the [TextEdit order pilot](docs/rua.md#desktop-orders)**. Read a synthetic order, redirect the red parcel by voice and reopen the document to verify both bins. A missing placement confirmation blocks the write.

In [real-time conveyor trials](docs/rua.md#real-time-conveyor), the arm delivered 14 of 16 parcels while the belt kept moving during inference. MiniCPM-o 5.5 selected a target once. A calibrated controller checked two fresh views before grasping. Two requests stopped before motion because the target could not be localized. [Paused trials and replay data](docs/rua.md#camera-grounding) · Simulation only. Live microphone control and hardware remain untested.

## The FlagOS stack

In the desktop experiments, the Mac encodes window frames as H.264. A WebRTC gateway samples frames against the audio clock and forwards them to MiniCPM-o. [Pi Agent Core](FlagDive/pi/runtime.mjs) validates and dispatches tool calls. FlagDive checks the target window and reads back the result through the application or saved file.

[FlagOS](https://docs.flagos.io/en/latest/overview.html) provides framework integrations, operators (FlagGems), compilation (FlagTree) and collective communication (FlagCX). See the [architecture notes](docs/architecture.md) for the desktop and gateway design.

<details>
<summary>View the desktop architecture diagram</summary>

[![FlagDive desktop architecture on FlagOS, from macOS applications and the agent harness to model inference and accelerator libraries.](docs/assets/architecture.svg)](docs/assets/architecture.svg)

</details>

## Project layout

| Path | Purpose |
| --- | --- |
| [FlagDive/solo/](FlagDive/solo/) · [FlagDive/rtc/](FlagDive/rtc/) | Capture, media transport, session timing, interruption and task state |
| [FlagDive/pi/](FlagDive/pi/) · [FlagDive/plugins/](FlagDive/plugins/) | Tool dispatch, computer controls and application integrations |
| [scripts/](scripts/) · [tests/](tests/) | Native builds, smoke checks and regression tests |
| [bench/](bench/) · [benchmarks/](benchmarks/) | Task fixtures, independent scoring and benchmark runners |

## Privacy and control

Use a test account and disposable documents. Model runs send audio, selected window content and tool results to the configured gateway and service. Close private windows first. Stopping blocks pending actions, but a submitted action may still finish. Check the document before retrying. Keep recordings, captures and raw logs private. See [data and permissions](SECURITY.md#data-and-permissions).

## Contributing

- **First contribution?** Run `node --test tests/task-state.test.cjs` after installation. Explore how [interrupted tasks](tests/task-state.test.cjs) reject stale actions or add a regression case. No Mac or model required.
- **Reproducing a result?** Follow the [evaluation protocol](benchmarks/README.md). [Report an issue](https://github.com/flagos-ai/FlagDive/issues/new) with the revision, environment, expected behavior and sanitized steps. Use the [private reporting guidance](SECURITY.md#reporting-a-problem) for sensitive findings.

[Contributing guide](CONTRIBUTING.md#contributing-to-flagdive) · [Desktop roadmap](docs/roadmap.md) · [Robot use tasks](https://github.com/flagos-ai/FlagDive/milestone/6) · [Contributors](https://github.com/flagos-ai/FlagDive/graphs/contributors)

## License

FlagDive source code is available under the [MIT License](LICENSE). Models, system voices and [third-party components](third_party/) retain their own licenses.
