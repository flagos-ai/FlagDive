# Isolated Linux video trials

This is a local Group C diagnostic for the [complex benchmark tracks](../../docs/complex-benchmarks.md). Keep the official DuplexCUA Web runner, its containers, data, judge and scores separate. The Linux desktop route uses visible Chromium and Mousepad on an Xorg console. It measures real input, tool use and task outcomes independently.

## Requirements

Use a disposable VM and account. X11 clients share a display and a malicious client can spoof window properties. Never use a personal desktop, real content, a browser profile with credentials or an untrusted page. Keep only the window manager and settings daemon on the test display. Run the fixture as a non-root, unprivileged user named fdtrial with a private home and Xauthority cookie. Use Xorg :0, depth 24, 1024×768 and the US keymap. The reference VM uses Debian 13 amd64, xfwm4 with compositing off, Chromium, Mousepad, fonts-noto-cjk, xdotool, python3-xlib, python3-av with libx264 and python3-pil with XCB. Copy fixture.py and surface.py to /home/fdtrial/bench. The VM must be idle between trials.

Use the normal FlagDive Node, Pi, RTC virtual environment, gateway and LAN MiniCPM-o configuration on the controller. Set FD_GUEST to an absolute path to your own pinned SSH launcher. It accepts a single remote command as one argument. The relay assumes the operator can run the two fixed guest commands as fdtrial. Do not grant the test account sudo. Prepare a 16 kHz mono PCM16 WAV per task. The Mandarin recordings here used macOS Tingting at 205 words per minute.

- pick — 请在当前页面单击选中杭州这一项，选中后就停。不要解释。
- copy — 请看浏览器的表格，把杭州对应的五位数字填入旁边的空白文本编辑器，按控制加 S 保存文件。只写数字，不要解释。

## One trial

On the guest as fdtrial inside the test session, run `python3 ~/bench/fixture.py start pick11 pick`. Choose a fresh run ID for every trial. For the second task use e.g. `copy11 copy`. The fixture shuffles five cities and generates fresh codes. It grants only the windows it just opened for 105 seconds. No scripted steps run during inference.

On the Mac, from the repository root, run:

```sh
node scripts/x11/trial.cjs "$PWD/scripts/x11/relay.sh" /private/path/pick.wav /private/path/pick11
```

Use a fresh output directory. Touch its `stop` file to cancel. Always end the matching trial on the guest after the controller exits, including on failure. Run `python3 ~/bench/fixture.py end pick11` to revoke input, take a final screenshot, score and close only the launched process groups. Preserve before.png, after.png, grade.json and material.json privately with the corresponding controller log.

## Boundaries

The guest checks client identity, foreground, geometry and stacking around capture. X11 BGR pixels become H.264 over the pinned SSH relay to the Mac, then WebRTC to the gateway at 10 Hz. Each model unit accepts up to ten frames. Frames can be held and a stall can abort a trial. The controller sees opaque stamps. No control tree, OCR, DOM, task transcript, clipboard, app API, model fallback or retry audio enters the decision loop. The model receives video, recorded audio and low-level tool receipts. Pi dispatches only native tool calls. XTest posts clicks, Alt+Tab and a limited set of keys. Text and save require focus on the granted editor. A receipt only confirms dispatch. The judge checks selected color on the final screen or exact bytes on disk, allowing a final LF. Neither audio output nor finish establishes success.
