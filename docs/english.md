# FlagDive

[中文主页](../README.md) · [Architecture](architecture.md) · [Setup](setup.md) · [Benchmarks](benchmarks.md)

FlagDive is a macOS research prototype for a voice agent that can watch a window, act while listening and verify what it saved. The main branch contains development source. There is no release yet.

The desktop benchmark uses ScreenCaptureKit, hardware H.264 encoding and a WebRTC video track to a LAN gateway. The gateway samples the latest decoded frame for a MiniCPM-o 5.5 Realtime WebSocket. Recorded 16 kHz PCM and tool messages use an ordered data channel. The benchmark never enables a second planner. Local speech recognition and Apple Vision assist the model, so scores measure the whole system.

Pi Agent Core dispatches tool calls from the one Realtime session. See the [Keynote plugin](keynote.md), [interactive trials](live.md) and [original comparison](pi.md). The separate SwiftUI microphone panel still uses the earlier audio protocol. Merging both paths and validating interruptions are prerequisites for the first release.

## Start offline

Use Node.js 22.19.0 or later. These checks do not open a microphone, capture a window or contact a model.

```sh
npm ci --ignore-scripts
npm test
```

On an Apple silicon Mac with an SDK supporting SpeechAnalyzer, build and verify the media helpers with Python 3.12.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r FlagDive/rtc/requirements.txt
scripts/build-media.sh
.venv/bin/python -B -m unittest discover -s tests -v
```

For a network smoke test, follow the commands in [Setup](setup.md). A real desktop trial also requires a compatible external CPM-o Desktop installation and a trusted deployment kit. It changes focus and overwrites a disposable test document. Review [the data boundaries](../SECURITY.md) before running it.

[MIT license](../LICENSE) · [Contributing](../CONTRIBUTING.md)
