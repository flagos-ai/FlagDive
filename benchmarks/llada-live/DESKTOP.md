# Private Linux desktop trials

This is the first device-level port of the [paired speech study](README.md).
It reuses the pinned `df8f317` MiniCPM-o realtime client, Pi Core runtime
and scheduler with a Linux X11 device. The Mac app and Octopus transport are
not exercised. Label the two **adapted** arms A-X and B-X. Neither is an
untouched macOS binary. Only the transfer fixture runs here.

## Comparison

- Each trial starts an isolated 960×640 Xvfb display with new NetSurf and
  Mousepad processes, a new user directory, a local HTML table and an empty
  editor file. The trial ID and arm never appear in the file path. The app
  windows overlap. The table begins in front. Each window is bound to its PID.
- The model receives 16 kHz Mandarin PCM in 20 ms packets and live desktop
  PNGs at 10 Hz over container loopback. Native 1,000 ms units and ten-frame
  stacking are held fixed. No extra planner, grounding model, AX, supplied
  transcript, target string or task-specific prompt. No raw user data.
- The only proposals allowed are a focus switch, a full-document text
  replacement with save, and finish. The Linux backend raises the other
  authorized window, or pastes the model's own text in the focused editor and
  sends Ctrl+S. It will never switch automatically on a write. No model
  output becomes a shell command. Tools pass through Pi and map to
  xdotool/xclip. The agent chooses the actions and text. This task does
  not measure raw pointer grounding, explicit shortcut selection or general
  open-ended application use.
- In A-X every action passes the existing scheduler's speech-quiet predicate.
  In B-X only a requested focus switch may start early. It has a single
  asynchronous admission slot and must obtain a fresh frame and a second
  foreground check before posting the result. Writes share the speech gate.
  Both arms keep capture and audio running concurrently. This tests one
  reversible-operation policy. It cannot establish semantic interrupt
  handling, multi-turn task recovery or a benefit for the full Live design.
- The actor receives only frames, synthetic speech and constrained device
  receipts. The input fixture driver builds the browser document. Only the
  separate local scoring process reads the target value. The driver verifies
  saved bytes against the requested text, regardless of correctness. The
  judge then compares those bytes to the hidden answer. A trial also needs
  a model-requested finish after correct persistence, Pi evidence, input
  identity, complete media drain and no stale writes for strict success.
- First effect is the first verified tool result after switching or saving.
  Times are relative to WAV end and include trailing silence. A negative
  latency means an effect occurred before the WAV ended. Receipt timestamps
  are upper bounds on first visible change. They do not measure the physical
  display or speaker. Each trial allows 35 seconds of input, including
  silence and the final drain boundary. No retries within a session.

## Staging

Use the [private GPU lab](DEPLOYMENT.md). Only operate on a disposable
network-disabled container. Run the following locally from the experiment
worktree. Never copy the scoring process or its answer key to the actor.

```sh
git archive --format=tar.gz -o .build/live/ab-runtime.tgz df8f317 \
  FlagDive/solo/{realtime,omni,receipts,scheduler,turns,task-state,transcript}.cjs \
  FlagDive/pi/runtime.mjs FlagDive/{duplex,intent,gateway}.cjs
node -e 'const {fixtures}=require("./benchmarks/llada-live/fixtures.cjs"); console.log(JSON.stringify(fixtures.filter(f=>f.task==="transfer").map(f=>f.environment.source)))' > .build/live/source.json
```

Place the archive and `stage_desk.py` in the lab root. Under a new `desk/`
place the root package-lock.json, `source.json`, `desk-resolve.sh` and
`desk.sh`. Keep the same five `voices/inputN.wav` fixtures as the handoff
diagnostics. Use Ubuntu Jammy x86-64 signed indices and Python 3 with
tarfile data filters. Node 22.22.0 and locked packages are hash checked and
unpacked without lifecycle scripts. Resolve desktop dependencies in a CPU
container based on the same image. Compare [the original package hashes](desk-debs.json)
to the newly resolved ones. The mirror can rotate its updates. Report
any drift before comparing trials.

```sh
cd "$root/desk"
bash desk-resolve.sh
tar xzf ../ab-runtime.tgz -C project
mkdir -p project/benchmarks/llada-live
```

Place `desk-run.cjs` and `xdesk.py` under that last directory. Start the
standalone MiniCPM-o lab from the parent directory. After the service is
ready, verify its exact container ID and issue these commands inside the
private namespace from the lab root. Installing changes only the disposable
container layer.

```sh
nerdctl -n "$nsp" exec -e AB_DISPOSABLE=yes "$id" bash /lab/desk/desk.sh install
for row in a1 b1 b2 a2 a3 b3 b4 a4 a5 b5; do
  side=${row:0:1}
  nerdctl -n "$nsp" exec -e AB_DISPOSABLE=yes "$id" bash /lab/desk/desk.sh \
    run "${side^^}" "input${row:1}" "pair-$row"
done
```

After the server is stopped, run `desk-report.py` in `desk/` with the ten
trial directory names as positional arguments. Move its JSONL output to
the local ignored trace directory. Run `node benchmarks/llada-live/desk-score.cjs
.build/live/pairs.jsonl` there from the worktree root after generating the
standard WAV fixtures. Retain failures and separate retries. A missing log
or an aborted session is a failed attempt. Do not compare these numbers
directly to the handoff probes or an official desktop benchmark.
