# OSWorld screenshot pilot

This [Goal 1](README.md) runner targets the 50 frozen assignments. Treat
bring-up runs as diagnostics. Do not substitute them for predeclared pilot
trials. The separate complete cohort is still pending.

## Boundary

The Linux operator owns the upstream VM, original task configuration,
`DesktopEnv.reset`, `step` (default pause) and `evaluate`. The clean boot gate
checks size and color variation before setup. The actor gets the instruction
once and the current 1920×1080 screenshot as JPEG. Only the operator sees
evaluator inputs, task setup, screenshots before reset or final reward. The
operator validates one `computer_13` command per step including WAIT, DONE and
FAIL. It accepts no scripts. This interface is a restricted subset, including
printable ASCII text up to 256 characters and common keyboard shortcuts.
Never use a personal desktop or credentials. Review assignments and limit
egress before starting the VM. Filtering shortcuts cannot sandbox GUI input.

The patched MiniCPM-o 5.5 server uses one image per 1,000 ms silent PCM unit
on a private WebSocket. This is a step-based screenshot test, distinct from
10 FPS Arena. A unit is a media timebase, not a wall-clock guarantee. No
microphone, system audio, GUI-Owl, AX, DOM, terminal observation or secondary
planner is involved. Pi validates the first complete proposal. The actor
rejects competing calls and waits for a fresh observation. It can resubmit
an unchanged observation up to twice when no usable action arrives. Missing
acknowledgment of a submitted step stops the run. Explicit FAIL comes only
from the model. Thirty steps exhaust the budget and trigger normal evaluation.
A silent timeout has no reward. Inputs are sealed before the optional last
receipt unit. Report service errors separately from the official task reward.

## Isolated Linux operator

Use a dedicated Linux x86-64 host with nested KVM and Docker. Keep the base
disk read-only. Use the [pinned checkout](README.md) under
`~/goal1/osworld/upstream` and copy `benchmarks/{osworld,verified}.py` to
`~/goal1/osworld/`. Install the upstream Python dependencies required by
DesktopEnv and its evaluators into `env/` there. The lab used Python 3.12
and CPU-only Torch for evaluator imports. No policy model runs on this host.
The operator restricts published Docker ports to loopback, uses user networking
and disables optional secret mounts. Its RAM override of 2560M is specific
to the constrained runner. Report resource-related failures separately.

From that directory, prepare the original Ubuntu artifact from the
[upstream provider](https://github.com/xlang-ai/OSWorld/blob/d8fa07996d58e6d0b88932502716d91b6feb3f6a/desktop_env/providers/docker/manager.py).
Check the SHA-256 of the archive before extracting it. Use a new directory
for setup. Private captures are optional and will never overwrite an existing file.

```sh
echo 'b795b6cd4c69b252c1b4f10150a347795555032501b60fd031751ed09b896712  Ubuntu.qcow2.zip' | sha256sum -c - &&
  unzip -n Ubuntu.qcow2.zip Ubuntu.qcow2 &&
  chmod 400 Ubuntu.qcow2 &&
  qemu-img check Ubuntu.qcow2
docker pull happysixd/osworld-docker@sha256:0e6497a9295647cf05bf2b2af522fdd79bdeba2737595259cab310a3bcf6baa9
PYTHONPATH=upstream env/bin/python -Bu verified.py Ubuntu.qcow2 --ram 2560M --probe
```

## Mac controller

Set FD_GUEST to an absolute, trusted SSH launcher for the dedicated operator
that accepts a single command and preserves stdin and stdout. Set up a private
loopback-only forward to the patched service on local port 51284. From the repo
root use a new ignored output directory, one instance at a time.

```sh
node benchmarks/verified.cjs os/$(node -p 'require("./benchmarks/pilot50.json").os[0]') experiments/runs/osworld-example
```

The raw event log records positions, step numbers, timing and transport
evidence. Keep logs and operator stderr private. Collect exactly one
`outcome.json` per assignment as JSONL for the [cohort scorer](README.md).
Retain errors and blocked cases. Only a valid upstream reward of 1 counts
as strict success.

The optional third argument requests a maximum slice count (1, 4 or 9). The
operator logs the negotiated value and fails on a mismatch. FD_OSWORLD_RAM
selects a fixed VM memory profile (2G, 2560M, 3G or 4G). Keep it constant for
a paired comparison. After two identical ineffective clicks on an unchanged
image, Pi refuses further repeats and reports the non-effect to the model.
An unchanged wait between clicks preserves this budget. A visible transition
resets it. The actor receives no alternate coordinates or task hints.

## Integration failures

- os-01, bc46f76, first frozen OS assignment, default one slice and 2560M.
  Reward 0 after 30 steps. The actor clicked the same point 21 times. Of
  29 successive JPEG comparisons only four changed. The 75 applied receipts
  included 45 rejected extra proposals. Three late proposals were retired.
  The model produced no speech packets. First post 883 ms after desktop
  readiness, total 206.16 s including 71.52 s until desktop ready.
- os-02, 2560M. QEMU refused to start due to available memory on the host.
  Zero steps. This environment failure provides no model evidence.

These attempts are outside the frozen scoring cohorts.

Set `FD_OSWORLD_POLICY=slots` to test the explicit [non-spoken slot
instructions](slot-probe.md). The baseline remains the default. Always
separate the two policies in results.

The runner pins one slice unless specified. New outcomes include a profile
with the RAM allocation, service, model, track, slice setting and instruction
policy. The scorer rejects mixed profiles, including a mix of legacy and
profiled rows. A legacy cohort without profiles cannot establish comparable
conditions. Record the exact commits and environment separately.

For post-run diagnosis on disposable, non-sensitive fixtures only, set
`FD_OSWORLD_AUDIT=1`. This keeps the identical JPEGs already supplied to
the actor in the private trial directory (0600 files). Each numbered frame
precedes its corresponding zero-based action. No new screenshot, evaluator
output or additional instruction is supplied to the actor. The option is off
by default. Keep images out of public logs and repositories.
