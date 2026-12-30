# Connect FlagDive to a FlagOS deployment

[English home](../README.md) · [中文部署指南](setup.md) · [Security](../SECURITY.md)

Start with the [offline tests and Mac build](../README.md#quick-start). Run the commands below from the repository root in the same shell. This guide connects the FlagDive agent harness to an existing FlagOS inference service. The repository includes the Mac client and gateway code. You supply the model service.

## Prepare a private gateway

Use a Linux host you control with Python 3.12, pip, SSH and a direct UDP route from the Mac. Verify the host key and configure SSH authentication before starting. The client uses SSH batch mode and strict host checking.

On the gateway, the following loopback endpoint must reach the model service.

```text
ws://127.0.0.1:51277/v1/realtime?model=MiniCPM-o-5_5
```

The service must support native full duplex, 16 kHz input, 24 kHz output, image acknowledgments, `session.sglang.stack_frames`, native function calls and tool-result acknowledgments. A text chat endpoint alone cannot run this example.

On the Mac, run `read` and enter the gateway's private IPv4 address when prompted. Keep credentials in your SSH configuration.

> **Check your checkout first.** If `FlagDive/gateway.cjs` still reads `process.env.SKY_GATEWAY` directly, use `SKY_GATEWAY` and `SKY_RTC_PYTHON` in place of the two `FLAGDIVE_` variables below. That client expects the receiver directory `skycpm-rtc` instead of `flagdive-rtc`. Use the same directory in all three installation commands.

```sh
read -r FLAGDIVE_GATEWAY
export FLAGDIVE_GATEWAY
export FLAGDIVE_RTC_PYTHON="$PWD/.venv/bin/python"
node -e 'require("./FlagDive/gateway.cjs").gateway()'
```

For a **new installation**, the following commands create a private receiver directory on the gateway. If it exists already, check the installation before replacing anything. Keep both copies of `peer.py` at the same revision.

```sh
ssh -o StrictHostKeyChecking=yes "$FLAGDIVE_GATEWAY" \
  'umask 077; mkdir -p ~/.local/share && mkdir ~/.local/share/flagdive-rtc' &&
scp -o StrictHostKeyChecking=yes FlagDive/rtc/peer.py FlagDive/rtc/requirements.txt \
  "$FLAGDIVE_GATEWAY":.local/share/flagdive-rtc/ &&
ssh -o StrictHostKeyChecking=yes "$FLAGDIVE_GATEWAY" \
  'cd ~/.local/share/flagdive-rtc && python3 -m pip install --target lib -r requirements.txt'
```

## Test the connection

```sh
node scripts/smoke-rtc.cjs
```

The test sends a neutral image and silent PCM through the real gateway. It never opens a microphone or captures a window. Look for `"units":5`, `"accepted":50` and `"errors":0`. If it fails, check the LAN route, SSH host key, Python environments and model session capabilities before granting desktop permissions.

## Prepare a Keynote task

The development runs used Apple silicon, macOS 27 and Chinese Keynote 16.0. Open Keynote once and finish its first-run prompts. Allow the process running the experiment to use Accessibility, Screen Recording and Automation for Keynote. Use a test account and close private windows and tabs.

Record a short Mandarin instruction as **16 kHz, mono, 16-bit PCM WAV**, between 1 and 45 seconds. For example, ask for a short presentation on planning a hike, then ask Keynote to save and export it. Use a separate file for an optional verbatim transcript. The transcript is shared with the same model.

Run the [Keynote example](../README.md#3-connect-a-model-and-try-keynote). The harness creates a blank deck and allows writes only to the new task document. Keynote creates the slides and exports the PowerPoint file. The verifier checks page order and editable text. It cannot judge the factual quality of the presentation.

## Interrupt an edit

Prepare two recordings in the same WAV format. In the first, request a slide and ask the agent to wait. In the second, ask it to change only the title, keep the body and export. This test also requires local Mandarin speech recognition resources.

```sh
node scripts/keynote-live.cjs \
  --wav "$HOME/task.wav" --interrupt "$HOME/revision.wav" \
  --out "$PWD/experiments/revision-$(date +%s)" \
  --fullscreen --reopen
```

The second recording starts only after the first content readback. If the model never calls the tool, the correction will never start. Add `--play` to hear model audio. Recorded runs leave the microphone closed.

Use **Stop** or **Take over** in the floating bar to end the run. Already submitted actions may finish. Review the document and the local event log before retrying. Do not upload raw logs, screenshots or recordings.

For the separate Preview, Calculator and TextEdit benchmark, see the [desktop setup](setup.md) and [measurement notes](benchmarks.md) in Chinese. That path also requires a trusted external CPM-o Desktop installation and its deployment kit.
