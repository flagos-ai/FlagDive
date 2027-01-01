# Running the isolated Arena actor

This is a research runner. A prepared lobby, a completed media stream and a
scored ladder are three separate outcomes. Read the [protocol](README.md) first.
The live desktop app is unaffected.

## Setup

Use an isolated Linux guest with a disposable account named `fdtrial`. The
reference setup has Chromium, Python 3.13 with PyAV (libx264), Pillow, PulseAudio
and parec. Use `python3 -m venv --system-site-packages ~/goal1/pw` in that account,
then `~/goal1/pw/bin/python -m pip install playwright==1.61.0`. Copy
`benchmarks/{host,arena}.py` to its `~/goal1/`. In that directory extract
`git archive 55382bfa4b0734debf00c2dde039a44ac342f878 skydive-arena` from the
upstream checkout. The launcher checks the entire asset tree hash. The sandboxed
browser uses a fresh offline context. Audio comes from a dedicated virtual sink
and its monitor. No microphone, user's browser, GPU credentials or application
automation permission is needed.

Set FD_GUEST to the absolute path of a pinned SSH launcher for this guest,
as in the [X11 lab](../scripts/x11/README.md). It must accept one command and
preserve stdin and stdout. The launcher invokes `sudo -n -Hu fdtrial`. Use only
in a controlled test environment. No model argument is interpolated in a shell.
The Mac requires the existing Node and RTC setup. Install a **separate** copy of
[peer.py](../FlagDive/rtc/peer.py) as `peer-arena-v1.py` alongside the other
Octopus receivers. Keep its hash with the raw run. Verify the local loopback
GUI-Owl 4B SGLang forward before using the optional
[coordinate track](../scripts/x11/owl/README.md).

## Run

From the repository root use one new directory per attempt.

```sh
node benchmarks/run.cjs B1 experiments/runs/arena-001 upstream 600 solo
node benchmarks/run.cjs B1 experiments/runs/arena-002 patched 600 solo
node benchmarks/run.cjs B1 experiments/runs/arena-003 patched 600 owl4b
```

Press Ctrl-C or create `stop` in the trial directory to cancel. The time limit
is a ceiling in seconds. A shorter probe is ineligible for direct comparison
with a full ladder. Keep raw events and exports private.

- Standard and patched endpoints are selected explicitly. No fallback across
  hosts. On the standard profile the task is included verbatim in the finish
  tool's description and must be echoed in the session update. The patched
  profile uses a single user message before audio, requests non-spoken action
  slots through the ceiling, and verifies the grant. These delivery modes
  differ. Report incompatibilities and do not attribute all differences to
  decoding.
- The guest supplies the upstream agent prompt and real-time 1280×800 pixels.
  Playwright captures the offline viewport as JPEG. PyAV encodes H.264.
  Octopus samples WebRTC at 10 Hz for one-second units, preserving dimensions
  and bounding each JPEG for the 1 MiB input limit. PCM16 is sent in 20 ms
  packets. The game clock keeps running during inference. A repeated slot
  counts as held even if its contents would be identical. Distinct frames,
  elapsed FPS and model decisions are different metrics.
- The model chooses all inputs, including Start. The runner offers clicks,
  moves, straight drags, single key presses and finish. These primitives
  do not cover every hold or combination. No privileged element or answer
  metadata enters the actor. In the assisted track, only click localization
  uses GUI-Owl on a cached screenshot matching the sampled digest. It never
  returns a plan. The action is refused on a changed view.
- Pi serializes inputs. One dependent proposal may wait at most 500 ms for
  another frame of the same scene. Each posted action is reviewed against
  subsequent frames. A screen change does not prove success. An unchanged
  screen limits repeated identical inputs. One capability-gated reminder can
  request a new decision. No replay of the prior action or input audio.
- The operator watches only for the final log download control. Its appearance
  irrevocably blocks browser inputs. No score or hint is sent to the actor.
  The client drains through the next complete media unit. The operator can
  export only after action revocation. Verify the detailed JSON separately,
  check `closed`, `session.done`, the browser role, audio and clock in
  `events.jsonl`. A failed drain or missing log must be reported even when
  one of them succeeded. An operator cutoff is not model-initiated completion.
