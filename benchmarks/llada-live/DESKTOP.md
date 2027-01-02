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

## January 1 paired study

The scored original sessions used actor commit `0298faa` on the pinned
client. An earlier, unscored A-X pilot with input 1 got the correct bytes
and timed out without a finish. The preceding device checks included a
failed one-shot clipboard paste. Keeping the selection owner available
through paste fixed that prior to any scored attempt. The browser and
editor ran as container root on a disposable display. No host display
was mounted. A new home directory on each run introduced a random temporary
path in each title bar, so the underlying table and PCM match across arms
but PNG hashes can differ. Inputs 3 and 5 share speech and have different
tables.

After the initial ten, a separate exploratory block changes only the
session instruction in both arms. The original instruction explicitly asks
the agent to wait for the complete utterance. The second allows early
focus changes when the goal is clear, retains the write gate and explicitly
requests a finish call on verified completion. To reproduce, stage the newer
actor and add `-e AB_INSTRUCTIONS=responsive` to the exec options, using
`prompt-$row` output folders and the same order. Do not pool the two blocks
for a causal estimate. Prompt order was fixed and the changes to timing
and finish guidance were delivered together.

The independent collector discards only dconf service activation notices
mixed into dbus-run-session stdout. All other non-JSON lines fail collection.
The scoring files order each pair A then B regardless of execution order.
Each block has ten sessions, not ten independent speech recordings. The
fixed-time server window was shared with no other trial. No session received
a retry or the content of any earlier session.

### Original instructions

[Original scores](desk-original.csv). Times are nearest-rank P50 / P95
in milliseconds after the end of the recording. First audio means the first
output packet received by the client. It did not reach a physical speaker.
Only verified correct saves contribute to the save column.

| Arm | First correct write | Exact final file | Strict | First audio | First effect | Correct save |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A-X | 4/5 | 4/5 | 1/5 | 1888 / 1918 | 3909 / 4883 | 6389 / 7229 |
| B-X | 4/5 | 4/5 | 2/5 | 1857 / 1921 | 3900 / 4884 | 7211 / 18375 |

All ten sessions completed media drain. 2670/2670 frames were accepted
and the maximum capture age at send was 64 ms. All 24 tool results were
acknowledged, including a rejection. A1, B1, A3, B3 and A5 had correct
saves but hit the deadline 9.0–21.1 seconds later. A4 proposed an empty
argument object for type and Pi denied it. B5 called finish after writing
a seven-character ID instead of the eight-character source. The same
incorrect value had already appeared in its note before the switch.
There were no observed post-cutoff saves. The first calls in all ten trials
were focus changes, at least 1917 ms after input ended. The experiment did
not exercise early admission.

Original collected JSONL SHA-256
`4b26090b8e3412b046e4415fbf31c33f005e0a79af1e7a15bbe036ad94a98561`.
Raw timing and session identifiers vary across runs. Original logs,
screenshots and PCM stay in the private lab.

### Responsive instructions

[Responsive scores](desk-responsive.csv). The same timing convention and
unchanged permissions apply. The two single successful saves have no
meaningful tail estimate. First effect excludes one untriggered case.

| Arm | First correct write | Exact final file | Strict | First audio | First effect | Correct save |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A-X | 1/5 | 1/5 | 1/5 | 1874 / 1886 | 4017 / 4966 (5) | 12319 (1) |
| B-X | 1/5 | 1/5 | 1/5 | 1879 / 1910 | 4041 / 4874 (4) | 12323 (1) |

A1 and B1 finished correctly. A2 and B2 recorded the correct source ID
in the tool note, switched successfully, received acknowledgement and
never submitted text. A3 switched without a note and stalled. B3 failed
on an undeclared tool before a valid proposal. A4 and B4 wrote wrong IDs.
A4 finished and B4 timed out. Both attempts at input 5 transposed the
same two characters and called finish. Model-requested finishes on
incorrect files therefore rose from 1/10 to 3/10, despite instructions
to check the screen. These are structured signals, not a transcript score.

2724/2724 submitted frames were accepted, with maximum age 65 ms at send.
Only 9/10 sessions completed drain. B3 ended after 124 submitted frames
and 11 complete units. All 20 valid calls received acknowledgements. No
post-cutoff save was observed. No call preceded WAV end, including the
earliest valid proposal at +729 ms. These tasks do not establish an
interrupt response time or an absence of late writes after user takeover.

Responsive collected JSONL SHA-256
`4179407a8d736e2d12fcec3083cf8735850cd0cc473b8688e9a0fd5b03a0132a`.

### Decision and limits

Keep the original instruction by default. In this small run, allowing an
earlier action in the scheduler did not elicit in-speech switching. The
stronger prompt coincided with weaker copying and did not reliably close
the task. This cannot distinguish sampling variation, prompt order, model
behavior or a server-side defect. Acknowledgement delivery alone did not
ensure continuation. The switch receipt contains action facts but does
not return the model's note. Next isolate retaining the model's own short
note across focus changes, with no access to the judge. Test a separate
bounded re-observation if progress stops. Never promote matching the
requested bytes alone to semantic success.

Two H100s served one isolated MiniCPM-o endpoint from approximately
14:49:45 to 15:04:02 CST, including warmup, staging and pilot. That is
about 0.48 allocated GPU-hours, with snapshots of 70,215 and 10,065 MiB
in use. The two measured blocks took 291 and 296 wall seconds including
inter-trial gaps. No tariff or peak memory measurement was available.
Inference used container loopback with external networking disabled.
Only the MiniCPM-o client and server ran. There were zero M4, Bison or
GLiDE requests from this experiment. The separate DSH code and score
review had no connection to inference or device control. The lab released
both devices after the runs.

The speech source was synthesized. No microphone or speaker test, Live
or Realtime-Venus desktop session, second decision agent, GUI-Owl or
independent official benchmark is included in these results.
