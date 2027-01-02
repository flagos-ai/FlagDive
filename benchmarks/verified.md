# OSWorld screenshot pilot

This [Goal 1](README.md) runner supports the frozen 50-assignment pilot and
the separate 360-assignment cohort. Treat bring-up runs as diagnostics.
Do not substitute them for predeclared trials or reuse pilot outcomes in
the full run.

## Optional terminal freshness check

For a **new** batch use `FD_OSWORLD_CHECK_FINISH=1` with
`FD_OSWORLD_POLICY=bound FD_OSWORLD_CHECK_POINTER=1`. This changes the
actor fingerprint. Keep the same setting across a cohort. Deploy the
matching operator by hash. The default remains off.

After Pi validates a proposed DONE the operator compares a fresh screenshot
against the current observation, including after a WAIT. The only response
is a boolean. The comparison uses the existing read budget. A positive
verdict is valid only for the immediately following DONE or stop. A stale
claim stops without a new WAIT or another decision. An ordinary pointer
check cannot authorize DONE. Explicit FAIL and operator stop remain available.

This checks screen identity at comparison time. A later change is still
possible, and animation can reject a valid claim. Only the upstream evaluator
can establish success. The optional Chromium regression uses scripted
proposals in 20 matched pairs after a refresh. All 20 changed views blocked
DONE and all 20 stable views forwarded it. These are transport controls.
The frozen live observation experiment at `ca69c56` does not use this option.

## First frozen pilot

[50 first attempts](verified-pilot-01.csv) with actor `aff8cbd` scored
**0/50 strict passes**, mean reward 0. All assignments reached a terminal
disposition. Only 15 reached the upstream evaluator, so this is an
incompletely evaluated pilot. The separate 360-task cohort remains unscored.
No attempts were replaced or retried.

| Guest network | Assigned | Local timeout | Upstream evaluated | Strict passes |
| --- | ---: | ---: | ---: | ---: |
| Internal bridge | 41 | 28 | 13 | 0 |
| User networking | 9 | 7 | 2 | 0 |

Of the 15 evaluated attempts, 14 exhausted 30 steps. The only submitted
DONE came at step 17 and earned zero. A local timeout means that the actor
ran out of proposals for the current observation before posting another
step. At the last observation of these 35 attempts, 20 had three refusals,
eight had three missing proposals, and seven had a mixture. This status
does not diagnose a network timeout. Sixteen attempts posted no steps.
Twenty issued no keyboard or pointer input, including four with no proposals.

The 562 environment steps comprised 360 keyboard or pointer inputs, 201
waits and one DONE. We observed different pixels after 255 of the inputs.
Of 201 waits, 151 returned identical pixels. These comparisons cannot prove
semantic progress. The primary sessions emitted 1,836 proposals and received
1,836 applied receipts including refusals. Another 37 isolated field reads
were acknowledged separately. Only six typing inputs were actually posted.
The transport recorded 1,096 early results that overtook earlier outcomes.
This operator predates [ordered replies](slot-probe.md#receipt-ordering-control)
and the subsequent named-key changes. No causal attribution to a particular
component is justified.

| Measured interval | Eligible | P50 (ms) | P95 (ms) |
| --- | ---: | ---: | ---: |
| Initial desktop to first keyboard or pointer input | 30/50 | 1432 | 6655 |
| Initial desktop to first changed observation following input | 30/50 | 4391.5 | 9534 |
| Full episode including setup and unsuccessful attempts | 50/50 | 162246 | 313896 |

P50 uses the median, P95 the nearest rank. Do not impute zero time for
missing inputs. The first two clocks start after desktop preparation.
These are text-instruction screenshot times. They do not measure spoken
commands, live video cadence or real-time interruption.

The pinned Ubuntu guest used 2 GiB RAM and the 30-step limit described
below. The solo actor used Pi, MiniCPM-o 5.5 on the patched service,
bound instructions, a four-slice cap, and no OCR, accessibility, auxiliary
grounding or delegated reasoning model. The operator and actor received
different data. The operator processed original task configurations and
the actor received only the instruction and allowed observations. Separate
synthetic browser controls ran during some guest setup gaps with no
simultaneous inference. Provider cache effects cannot be excluded.

The CSV uses one-based positions in the pinned batch order. Match each
network column to the reviewed sheet, keep every row and use the scoring
commands below. The recheck matched the plan order, each final event and
outcome, the batch JSONL and the separately computed score. Raw screens,
instructions, key values, account information and machine paths stay private.

## Boundary

The Linux operator owns the upstream VM, original task configuration,
`DesktopEnv.reset`, `step` and `evaluate`. The clean boot gate
checks size and color variation before setup. After reset we follow the
[pinned reference loop](https://github.com/xlang-ai/OSWorld/blob/d8fa07996d58e6d0b88932502716d91b6feb3f6a/lib_run_single.py#L15-L65)
and wait 60 seconds before a fresh observation. The reset image may show
the launcher while an application is starting. We seal actor input before
the 20-second pre-evaluation wait. Neither wait consumes an action or a
model unit. We retain the 2-second step pause of the original diagnostic
runs, explicitly overriding the upstream CLI default of zero. We do not
use the reference loop's optional recording or arbitrary Python actions.

The actor gets the instruction once per connection and the current 1920×1080 screenshot as JPEG. Only the operator sees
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
an unchanged observation up to twice when no usable action arrives by default.
The opt-in adaptive interface may request one further decision in a new
context before the first post. This does not increase the step budget. Missing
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
The operator restricts published Docker ports to loopback, uses QEMU user networking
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
PYTHONPATH=upstream env/bin/python -Bu verified.py Ubuntu.qcow2 --ram 2G --isolated --probe
```

For synthetic account or mail fixtures, use `--isolated` on a dedicated Linux
operator. The container joins a fresh [internal Docker bridge](https://docs.docker.com/reference/cli/docker/network/create/#network-internal-mode---internal)
with no port publishing. The host reaches only its assigned guest address
for the upstream controller. The operator checks the sole network, membership
and port bindings before waiting for the desktop. A failed check stops the
launch. It never retries on an ordinary bridge. The host remains reachable
from the bridge, so keep secrets and unrelated services off this operator.
Host-side fixture retrieval and evaluation are separate. This mode does
not attest to an offline model deployment.

## Mac controller

The optional [first-decision recovery experiment](opening.md) keeps
the default grouped interface until a task stalls before its first
step. It requires the bound policy and cannot stack with follow-up mode.

Set FD_GUEST to an absolute, trusted SSH launcher for the dedicated operator
that accepts a single command and preserves stdin and stdout. Set up a private
loopback-only forward to the patched service on local port 51284. From the repo
root use a new ignored output directory, one instance at a time.

```sh
node benchmarks/verified.cjs os/$(node -p 'require("./benchmarks/pilot50.json").os[0]') experiments/runs/osworld-example
```

The controller checks the remote operator SHA-256 before launching a guest.
Keep both copies of verified.py in sync. The raw event log records positions,
step numbers, timing and transport evidence. FD_OSWORLD_AUDIT=1 also stores
screenshots and modifier combinations in a private trial directory.
The controller does not log typing payloads. Operator logs can include them. Keep logs and operator stderr private. Collect exactly one
`outcome.json` per assignment as JSONL for the [cohort scorer](README.md).
Retain errors and blocked cases. Only a valid upstream reward of 1 counts
as strict success.

### Repeated key observations

The bound actor records a comparison for posted plain key presses that
have a following screenshot. The comparison never exports a key, label,
hash or image. Only a named non-printing key on a previously unchanged
view is compared with its predecessor. A different tool, an unknown
effect, an empty decision or a fresh connection clears the history.
Letters, digits and space are excluded. The existing hotkey guard is
independent.

Set `FD_OSWORLD_REVIEW_KEYS=1` with `FD_OSWORLD_POLICY=bound` for a
separate run. Leave follow-up disabled. Unset the review flag to keep
measurement without changing any receipts. The profile pins this choice.
The optional feedback uses the existing LivePilot recovery history. It
adds a fixed review hint to the second unchanged result when the same
named key was pressed on the same pixels and earlier calls had applied
receipts at the next proposal. A late receipt never qualifies retroactively.
There is at most one hint per run of identical unchanged presses. This
does not add calls, replay input, revoke a key or claim the task failed.

Use `python3 benchmarks/verified_stats.py --keys --run solo-001 377dbbe "$RUN/solo/001"`
for a private trace. The [archived coverage](press-effects.csv) includes
all 100 first attempts from [the paired pilot](https://github.com/flagos-ai/FlagDive/pull/39).
These are the original MiniCPM-o 5.5 patched-service screenshot runs
with four image slices. The assisted arm added coordinate localization
only. The old logs cannot distinguish the keys in a sequence, so
identity and review counts are blank. The final guest step can lack
an observation and is counted as unknown.

| Track | Presses | Changed | Unchanged | Unknown | Trials with ≥2 consecutive unchanged presses | Longest run |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Solo | 196 | 139 | 50 | 7 | 5/50 | 4 |
| Assisted | 205 | 150 | 49 | 6 | 3/50 | 12 |

The pixel flag does not measure goal progress. In a local Chromium
control, three left-arrow presses produced identical screenshots both
at a field boundary and while moving the hidden caret from position
six to three. Both received one hint. A visible list selection and
printable input received none. All presses were sent. Run with
`FD_KEY_PLAYWRIGHT="$PW" node --test tests/verified.test.cjs` where
`PW` is the absolute path to Playwright 1.61.1. This control uses
scripted proposals through Pi and real browser input.

#### Paired model test

Use the [frozen order](key-review-plan.csv) in fresh browser contexts
on one dedicated patched service. The actor gets the instruction and
screenshots. A separate check reads both selections after shutdown.
The layouts are new draws from existing fixtures. Keep all attempts
and compare exact final keyboard-only success, incorrect completion
claims, eligible reviews, prompts, time to first input and session
duration. Check for identical initial images within every pair. Report
timeouts and missing calls with their original denominators. No model
effect is established by either the archived traces or the controls.

```sh
tail -n +2 benchmarks/key-review-plan.csv |
while IFS=, read -r pair seed fixture first second; do
  for arm in "$first" "$second"; do
    node tests/browser-options.cjs "$PW" "$seed" grouped 4 "$arm" solo "$fixture" 12 none || exit 1
  done
done
```

#### Live keyboard result

All [40 attempts](key-review-results.csv) at `b1f24a6` completed on the
patched solo service in plan order. Each pair started with identical
screenshots. Both sides received the same written request and four-slice
screenshots. No voice, locator, secondary model or post-run reader was
enabled. The independent DOM check ran only after actor shutdown.

| Metric | Reference | Review hint |
| --- | ---: | ---: |
| Exact final selections with keyboard only | 3/20 | 3/20 |
| Exact at any point | 4/20 | 4/20 |
| DONE with incorrect final state / all DONE | 2/2 | 0/2 |
| Reached 12 steps without a terminal post | 14/20 | 14/20 |
| Eligible reviews / hints sent | 13 / 0 | 14 / 14 |
| Tool calls / applied results | 482 / 482 | 502 / 502 |
| First input P50 / P95 in ms | 843 / 929 | 840.5 / 886 |
| Through actor drain P50 / P95 in ms | 7,234 / 7,490 | 7,269 / 8,358 |

Both sides passed two pairs. Each passed one more on its own. Both
failed the remaining 16. Each scored 1/10 on the first instruction
variant and 2/10 on the second. No run timed out or lacked input. Clocks
start before the initial capture and connection (20 observations per arm,
median and nearest-rank P95). The `idle` column counts decisions without
a call. The `limit` flag excludes terminal posts at the step cap.

The hint reached 13/20 sessions. The difference in two completion claims
per arm is weak evidence. The final success rate was unchanged and the
tail grew. Leave the hint off by default.

### Reproducible batch operation

Use a frozen checkout and one dedicated model slot. The controller uses
the pinned manifest and prints a review sheet in a stable hash order.
Review the upstream configs on the operator side before starting. Replace
every `pending` with `run` (user networking), `isolated` (internal bridge),
or an actual obstacle (`account`, `network`,
`external_action`, `missing_fixture`, `permission`). No other value is
accepted. A blocked assignment stays in the denominator at zero and
prevents a claim of full evaluation. The sheet never reaches the model.
Choose networking for authorization and connectivity before starting.
It cannot change tool access, prompts or scoring. The plan pins this choice
and each executed row records `guest_network`. The batch summary reports
assigned, evaluated and strict pass counts by guest network. Keep any
blocked cases in the overall denominator.

```sh
lab=experiments/runs/goal1
python3 benchmarks/verified_batch.py "$lab/OSWorld" > "$lab/pilot.tsv"
# Review the assignments before the next command.
FD_OSWORLD_POLICY=bound FD_OSWORLD_RAM=2G python3 benchmarks/verified_batch.py \
  "$lab/OSWorld" --slices 4 --review "$lab/pilot.tsv" --out "$lab/pilot-run"
python3 benchmarks/osworld.py "$lab/OSWorld" --score "$lab/pilot-run/outcomes.jsonl"
```

Use a fresh directory. The plan pins the profile, exact order, review and
task spec digest. To stop between assignments, create `stop` inside the
batch directory. Remove it and repeat the same run command to resume.
An interrupted controller stops dispatch. Existing outcomes must match
their final event, including failures. An unresolved trial prevents a
restart. Never delete it or silently replace a failure. The final JSONL is
written only after checking all assigned rows. Recheck it with the
independent scorer above. The batch runner never invokes a judge itself.

After the pilot, use `--full` on the sheet, batch and scoring commands
with new paths for the independent cohort. The guest checks full membership
before boot. Keep the same authority and safety checks for both cohorts.

### Separate direct and assisted tracks

After **both** reports close, check the pair without a model or guest.
Use the original review sheet, the pinned upstream tree and the two
output directories in solo then assisted order. Add `--full` for the
independent full cohort.

```sh
python3 benchmarks/verified_batch.py "$lab/OSWorld" --review "$lab/pilot.tsv" \
  --audit-pair "$lab/solo" "$lab/owl4b"
```

This read-only check recomputes the assignment order and spec digest,
then reconciles each outcome, final event and ordered report. The two
plans must agree on permissions, network choices, operator and runtime
settings. Only the track and actor hash may differ. Record both hashes
and verify the source revisions separately. Matching metadata cannot
establish that a running service used the same weights. The overlap
counts use strict passes across all assignments. A blocked, timed out or
errored trial still counts as a failure. Check each track's evaluated
count before interpreting the result.

The default is `FD_OSWORLD_TRACK=solo`. For a controlled comparison, use
`FD_OSWORLD_POLICY=bound` and `FD_OSWORLD_CHECK_POINTER=1` in **both**
directories. Set `FD_OSWORLD_TRACK=owl4b` only in the assisted directory
with a private GUI-Owl 4B point service forwarded to 127.0.0.1:51282.
This track always requires the view check. The profile, tool declarations
and actor hash distinguish the runs. Never pool scores or substitute
assisted trials for missing solo assignments.

The default `FD_OSWORLD_INTERFACE=grouped` uses a single pointer tool
with an explicit action kind. An experimental `discrete` setting uses
five distinct pointer verbs and the non-spoken slot instructions from
the [cold-start controls](slot-probe.md#cold-start-proposals-on-a-clean-desktop).
It requires the bound policy and enforces the pre-pointer view check.
It preserves focus inspection, typing constraints, Pi permissions, one
input per step and the chosen localization track. A field inspection
still has only its read-only classification tool. Each profile fixes one
interface for the entire cohort. Never choose a tool set from an assignment
or switch it after seeing the result. Start a new batch for a new profile.
These interface controls have no OSWorld completion result yet.

### Requesting a new observation after a stale pointer check

Set `FD_OSWORLD_REOBSERVE=1` with `FD_OSWORLD_POLICY=bound` and
`FD_OSWORLD_CHECK_POINTER=1` in a **new** batch. Use grouped or discrete
tools without follow-up. Leave the switch off in the reference arm.
The actor profile, operator hash and decision log identify the run.
The default still stops on a mismatch.

If the live pointer check explicitly reports different pixels, the old
action is refused. Once per episode the model may request one standalone
`wait` in the next unit on the same connection. It sees the old screenshot
and refusal. The comparison supplies no pixels, target or replacement
coordinate. Only a new call after application of all prior receipts can
reach Pi. The guest independently limits this exception to a single plain
`WAIT`. This consumes an ordinary upstream step and its normal pause.
The next proposal must clear the wait receipt and the usual input checks
on the returned observation. Mixed proposals, silence and repeated
mismatches stop the attempt. An uncertain write never grants a retry.

`verified_stats.py --flow` separates offers, stopped renewals, confirmed
waits and subsequent input. `refresh_to_input_ms` starts at the offer and
excludes terminal calls and waits as endpoints. Use the evaluator reward
for completion. A later input alone establishes no task success.

To exercise dispatch on a local machine with Playwright and Chromium,
set `PW` to the absolute Playwright module path. These commands run
separate experiments.

```sh
# Offline. Scripted model calls against 20 pairs of moving browser controls.
FD_REOBSERVE_PLAYWRIGHT="$PW" node --test tests/verified.test.cjs

# Live. Requires a dedicated realtime service forwarded to loopback port 51284.
# The browser changes layout on its own timer. No answer is sent to the actor.
for arm in 0 1
do
  FD_OSWORLD_REOBSERVE="$arm" node tests/browser-options.cjs "$PW" \
    123456789abcdeff grouped 4 off solo reflow 6 none
done
```

The offline control stopped on 20/20 revoked proposals. With a scripted
wait and fresh click, 20/20 pairs reached the moved button. Neither arm
clicked the revoked point. These numbers measure transport and execution
only. For live pairs require matching initial screenshot hashes, report
whether a mismatch occurred, and score `exact` from the final selection
after the actor disconnects. Keep all starts in the denominator.

#### Live stale-view recovery

The [20 pairs](reflow-plan.csv) at `e35734b` used the command above in
alternating order, each in a fresh Chromium context. The patched solo
model received a written request and screenshots. No speech, locator,
additional decision model or model-side DOM access was enabled. Both
arms had identical initial screenshot hashes per pair. The page moved
the controls on its own timer. The [full results](reflow-results.csv)
retain all starts including failures.

| Metric | Stop on change | Offer observation |
| --- | ---: | ---: |
| Mismatch before first pointer input | 20/20 | 20/20 |
| Tool calls / applied results | 20 / 20 | 68 / 68 |
| Confirmed waits | 0 | 0 |
| Physical inputs | 0 | 0 |
| Exact final state | 0/20 | 0/20 |
| Session P50 / P95 in ms | 1,518.5 / 1,575 | 1,829 / 1,926 |

In all 20 offers the next decision unit contained a pointer proposal
and a wait. Eight also contained finish. The `mixed_*` columns record that
combination in the unit after the refused click. No batch authorized
a standalone wait. No stale click or finish reached the browser.
First-input time and hit rate have no samples. Session timing includes
capture, connection and drain, with 20 observations per arm (median and
nearest-rank P95). All sessions ended before the six-step limit.

The scripted check above only establishes that a correctly formed
request can work. With live proposals the extra round cost time without
recovering a single view. Keep the option disabled. A future controller
should make revoked write permissions clear before the next proposal
while preserving the ban on reusing coordinates.

#### Read-only recovery experiment

`FD_OSWORLD_REOBSERVE=readonly` reserves one decision unit for
observation **before** a new proposal is received. It is disabled by
default. Mode `1` keeps the original single-call rule. Mode `0` stops on
revocation. All three use the same Pi action vocabulary and live
comparison. The profile and source digest distinguish them.

In the reserved unit only one explicitly requested, empty-argument
wait can be admitted. The original stale call stays refused. Other
actions receive negative receipts in order, with no pending pointer,
write or completion claim on the new image. Invalid argument encoding,
duplicate waits, fail, cancelled generation and unsettled receipts
prevent renewal. A conflicting finish can never confirm completion.
The model must make a new decision on the next observation. A late
receipt cannot authorize an earlier proposal.

The operator still accepts at most one ordinary WAIT after a failed
view check, consuming a step. No extra screenshot, target or automatic
action is provided. The timed page movement, labels and target sets
belong solely to the browser fixtures.

The 20-layout Chromium control now has four arms. With scripted calls
the original standalone wait and the read-only mixed unit each reached
the relocated button 20/20 times. The disabled arm and original mixed
unit stopped 20/20 times. No revoked click reached the page across 80
trials. This establishes execution behavior only.

The [paired plan](readonly-plan.csv) interleaves the original 20
checkbox layouts with 20 new radio-button preference layouts. Use one
dedicated patched service, check equal initial images per pair, and
keep the two fixtures separate. Report explicit wait acceptance, fresh
input after refresh, exact final selection, false completion and
first-input and session times. The independent selection check happens
after actor shutdown.

```sh
tail -n +2 benchmarks/readonly-plan.csv |
while IFS=, read -r pair seed fixture first second; do
  for mode in "$first" "$second"; do
    FD_OSWORLD_REOBSERVE="$mode" node tests/browser-options.cjs "$PW" \
      "$seed" grouped 4 off solo "$fixture" 6 none || exit 1
  done
done
```

### Repeated waits with competing input

For a separate screenshot experiment, set `FD_OSWORLD_WAIT_TURN=1`,
`FD_OSWORLD_POLICY=bound` and `FD_OSWORLD_CHECK_POINTER=1`. Leave
`FD_OSWORLD_FOLLOWUP` unset. Use a fresh output directory. Unset
`FD_OSWORLD_WAIT_TURN` to restore the reference. The batch profile
and actor hash bind this choice across all assignments.

The first wait runs normally. Reconsider a second wait only when both
consecutive units start with a wait and also propose input. The earlier
wait must have returned unchanged pixels, the operator must have refused
every trailing call, and all earlier receipts must have been applied
before the next unit's first proposal. This checks observed event order.
The service may have begun generating a call earlier.

The actor refuses the entire repeated conflict and asks for a fresh
decision within the existing attempt budget. A standalone wait remains
available. No discarded action or argument is saved for execution. The
screen must match before re-observation and immediately before posting.
A mismatch, late receipt on the retry or exhausted budget stops the step.
Pi retains all input checks. The actor cannot read the evaluator.

#### Historical coverage

The [audit](wait-turn.csv) covers both 50-assignment tracks of the
[frozen pilot](https://github.com/flagos-ai/FlagDive/pull/39) at
`377dbbe`. Each first attempt used MiniCPM-o 5.5 on the patched service,
four slices and one desktop screenshot per decision unit. GUI-Owl 4B
only located pointer targets in the assisted track. There was no live
microphone or continuous video in this pilot.

| Track | First eligible conflict | Original wait unchanged | Original wait changed | Original strict passes |
| --- | ---: | ---: | ---: | ---: |
| Solo | 5/50 | 5 | 0 | 0/50 |
| Assisted | 3/50 | 2 | 1 | 1/50 |

For a complete private run, `node benchmarks/wait-audit.cjs "$RUN/solo"`
replays only tool metadata and transition flags. Repeat with `"$RUN/owl4b"`.
The audit stops detecting at the first divergence per trial. The final
columns give the **original** post-to-observation effect and elapsed
milliseconds. The old trace cannot establish a fresh view match, the
next model response or any time saved. In particular, one historical
wait coincided with a visible transition. The new profile has no live
task score yet.

To test the dispatch boundary in a disposable offline Chromium, set
`FD_WAIT_PLAYWRIGHT` to an absolute path to the installed Playwright
module and run `node --test tests/verified.test.cjs`. This uses scripted
proposals and real browser input. It tests stale views and dropped
clicks without measuring model behavior.

### Bounded opportunity after feedback

For the separate, opt-in `cold` mode, see [pre-input recovery and the
isolated X11 comparison](cold-recovery.md). It requires a negative
receipt and no earlier post. It uses a new context once.

Set `FD_OSWORLD_FOLLOWUP=1` only with the bound policy and live view
checks. Leave it unset for the reference. The option is pinned in the
profile and actor hash. It allows at most one additional decision unit
per episode, on the current model connection, if a step ran out of
attempts just after an idle reminder or a correctable pointer or key
format refusal. It never resubmits a prior action. No additional user
text, tool, permission or guest step is granted.

The operator must match the live screenshot before asking again. All
prior receipts must be applied before admitting a new proposal. Pi
still enforces permissions, focus checks and the existing input guards.
It rechecks the view before dispatch. A changed view stops the step.
The guest's eight read limit remains in effect. One unit is reserved
for the final receipt drain. There is no added decision after an input
with an unknown outcome. The opt-in profile has no OSWorld score yet.
See the [paired browser control](slot-probe.md#one-extra-decision-after-feedback)
for the separate screenshot experiment and the cases where a matching
view still produced no action.

The feedback opportunity belongs to the episode. Receipt IDs belong to
one connection. If typing requires a separate focus check, the first
proposal is withheld and its session is drained. Only a fresh proposal
from the resumed session can be dispatched, with its own receipt check
and a live view match. A replaced session cannot authorize input or
route an old call ID to a new peer. When a connection reaches the unit
limit, `decision.limit` records the local stop without counting an
unsent request as model silence.

The separation of advice and execution checks follows the
[FlagScale-Agent guard design](https://github.com/flagos-ai/FlagScale-Agent/blob/463063ae3ff76fc3db29a066865ac784991e0909/flagscale_agent/react/guard/__init__.py).
The [time budget guard](https://github.com/flagos-ai/FlagScale-Agent/blob/463063ae3ff76fc3db29a066865ac784991e0909/flagscale_agent/react/guard/time_budget.py)
also separates warnings from blocking. These are design references.
FlagDive uses the existing Pi dispatch path and adds no guard framework.

On a named pointer proposal the operator converts only the current JPEG
to a 1600×900 PNG. The point service receives this and the short target
description. The model retains the decision to click, move or drag.
There is no fallback point. Before a pointer action in either checked
track, the operator compares a new screenshot against the original JPEG.
Only a match flag returns to the controller. No new pixels, DOM or score
reach the actor. A mismatch stops the attempt before posting. This is
conservative on changing screens. A change after the check is still possible.
These checks take time but do not call `env.step`. Disclose this extra
operator read separately from ordinary screenshot-only trials.

To interleave two fresh, separately pinned batches, use the same reviewed
sheet and `--through N` with each batch command. Start with 1, increment
after both controllers finish that assignment and alternate which runs
first. This never chooses a task by content. A partial batch has no score.
The operator can be installed beside the existing launcher as
`verified-<sha256-of-verified.py>.py`. The client verifies the selected
file before every launch.

The optional third argument requests a maximum slice count (1, 4 or 9). The
operator logs the negotiated value and fails on a mismatch. FD_OSWORLD_RAM
selects a fixed VM memory profile (2G, 2560M, 3G or 4G). Keep it constant for
a paired comparison. After two identical ineffective clicks on an unchanged
image, Pi refuses further repeats and reports the non-effect to the model.
An unchanged wait between clicks preserves this budget. A visible transition
resets it. The actor receives no alternate coordinates or task hints.

## Integration failures

The original os-01 through os-06 and code-01 through code-02 runs used the
immediate reset observation and evaluated without the 20-second wait. They
predate the operator hash check. Do not pool them with the corrected runs.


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

## Optional terminal diagnostic

By default a local stop without another accepted step ends the attempt with
zero reward. For a separate diagnostic cohort only, set
`FD_OSWORLD_TIMEOUT_AUDIT=1` on the controller and use `--isolated`.
Deploy the matching operator first. Use a new run directory and keep
the profile separate from all standard trials. This setting can add
20 seconds of settlement and the cost of evaluation. The evaluator may
run post-configuration in the disposable guest.

After at least one physical input and a local stop (including an
exhausted decision budget or a rejected stale view), the
controller drains the actor and closes the input stream with a final stop.
The operator then settles and runs the pinned evaluator once. It sends no
additional observation, action or feedback to the actor. An interrupted
drain, disconnected actor or wait-only attempt cannot authorize the check.
If cancellation arrives after authorization, the controller discards
the pending result and records an error. An already authorized operator
may still finish evaluation and clean up its guest.
The private outcome records `timeout_check` as a number in [0, 1] or
`error`. A positive check can flag a possible missed completion for
inspection. All timeouts stay unevaluated for scoring with zero reward,
even if the check returns 1. Never apply this check retroactively to a
different guest state.

## Single-case diagnostics

The [attempt ledger](verified-diagnostics.csv) covers repeated fresh boots of
the same OS assignment, `os/bedcedc4-4d72-425e-ad62-21960b11fe0d`. It is a
mechanism check outside both cohorts. Never pool these rows into a success
rate or use them in place of the pilot. The task asks the agent to change
an Ubuntu display setting. Its original exact-match evaluator runs outside
the actor. The action stream cannot inspect that setting through an API.

The 2G rows vary the maximum image slice count and the non-spoken tool
instructions independently. All use the same JPEG dimensions and action
interface. Slices are a negotiated image preprocessing limit. They are
neither new observations nor additional decisions.

- os-03, baseline, one slice. After explicit change feedback, repeats at the
  busiest coordinate fell to eight, but a longer click, type and wait
  sequence repeated while the screen continued to change. Zero reward at
  the step cap. The memory allocation also changed since os-01.
- os-04, baseline, four slices. Seven steps including model DONE, reward
  zero. Two consecutive clicks at the same point each changed pixels.
  No screenshot history was retained, so their semantic effect is unknown.
- os-05, slots, one slice. The first unit proposed click and wait together.
  After 14 completed steps, three consecutive proposals attempted the same
  blocked click. The actor stopped without sending FAIL or requesting an
  evaluation. The timeout counts as zero. All 45 admitted calls received
  applied receipts. Three late proposals were retired.

The first-post latency starts when the first desktop observation reaches
the controller and includes model connection. Next-post latency starts
when a new observation arrives, includes local retries, and excludes the
guest's previous action and wait. The final DONE and WAIT actions count
as posts. JPEG differences are byte comparisons on consecutive observations.
They can reflect unrelated movement. A completed step, a changed screenshot,
a model finish request and an evaluator pass have distinct meanings.

### Why the settings diagnostic failed

os-06 combined explicit slots and four slices. The actor correctly opened
the top-right menu and selected Settings. The next frame still showed the
launch indicator. The Power panel eventually showed Screen Blank and
Automatic Suspend. The requested Dim screen when inactive control was not
visible. The model toggled the Screen Blank menu without changing its value,
searched for a related term, and later clicked the desktop outside Settings.
A transient system notification produced two unrelated JPEG changes. All
30 decision units generated multiple proposals despite the static probe
improvement. The judge returned zero, with 83/83 receipts and zero speech
packets. Absence in these frames does not establish that the task is impossible.

All four fixed-memory conditions had zero strict success on this one task.
Three were judged and one stopped early. The single-case trials give no
basis for a general ranking. Keep the case, including the unverified timeout,
in the assigned pilot. A separate application test must use a fresh desktop.

### Separate application check

Use a fresh VM for each VS Code attempt. We used the assignment
`vs_code/57242fad-77ca-454f-b71b-f187181a9f23` with four slices, explicit
slots and 2G. The goal is to create a named Python file on the guest desktop
through the editor. This assignment is separate from the settings diagnostics.

The first run (code-01, 89d7b61) returned reward 0 after 30 steps and 85/85
applied receipts. The first screenshot showed the desktop while the editor
was starting. The model clicked Home and the mail icon, opened a Save Workspace
dialog in VS Code, then typed into an unrelated name field in the disposable
mail setup window. A separate read-only check found no requested file. No
private account, user desktop or real mailbox was connected. A timeout or
no-effect check alone cannot catch text that visibly changes the wrong view.

The subsequent write guard remembers at most four recent payloads in process
memory. It refuses an exact repeated string at the last click point within
eight pixels and returns a refusal without the text. A different point with
a visual change or a Tab press with a visual change lets the actor revisit
the decision. This heuristic can reject legitimate repetition. It cannot
verify field identity, prevent an initial misdirected write or catch changed
wording. Keep it within the isolated screenshot runner. No additional model,
foreground API or OCR is involved.

The [paired diagnostics](editor-diagnostics.csv) include a second fresh guest
(code-02, 9033336) with the guard enabled. It refused ten repeated inputs.
Typing actions sent to the guest fell from 12 to 5 across these two runs.
The model still entered a path in the VS Code settings search box. All 116
tool receipts were applied, yet the requested file was absent on independent
inspection and the official evaluator gave 0 after 30 steps. Both attempts
failed on the same assignment. Their action sequences differed, so this pair
cannot establish a causal reduction in errors or an accuracy improvement.
The frozen 50-case pilot excludes both diagnostic runs.


## Focus policy

Use `FD_OSWORLD_POLICY=focus` with the same runner and slice count. This
experimental prompt asks the actor to use the foreground application and
check the focused control. One pointer declaration multiplexes five mouse
operations. The actor chooses a kind and normalized coordinates. A missing
kind cannot default to a click. Keyboard shortcuts, typing, scrolling and
explicit wait/finish/fail remain available. The same Pi checks, write fence,
coordinate mapping, step budget and guest input limits apply. The choice of
shortcut stays with the model. No application, path, sequence or solution
appears in the policy.

For a proposal-only comparison on a sanitized lab image, run
`node benchmarks/slot-probe.cjs screen.jpg --first task.txt` through the
same loopback forward. Use only the original user instruction in task.txt.
This opens a fresh session per policy with four slices, sends a single
observation and refuses every proposal. A sealed unit may drain receipts.
The action column reports a decoded input category before Pi validation.
An unrecognized proposal has no valid primitive. There is no desktop step,
no tool execution and no score. Never count this as task completion.

The [four paired screenshots](focus-proposals.csv) come from the isolated
editor failures. Under slots, all four first proposals were clicks. Under
focus, three were shortcuts and one lacked a mouse operation. These are
selected development frames. No input was executed in these eight sessions.

## Pre-write focus review

`FD_OSWORLD_POLICY=bound` adds a separate check before a TYPING step. The
actor declares the visible field and intended use. Pi refuses disagreement.
A matching claim is insufficient. The first proposal is refused, its result
drained and the session closed. The same MiniCPM-o 5.5 reads the current
screenshot in a clean context, with a single field classification schema,
no user task, no proposed payload and no desktop tool. A concurrent request
to this deployment returned HTTP 503, so all sessions run serially.

A new actor context receives the original goal, at most five input names
or validated combinations, and the estimated role. A fresh proposal must
match the estimate in the same observation. A timeout or connection error
fails closed. The earlier text is never resubmitted by the controller.
The extra proposal allowance covers the rejected review request. Review
units add inference and wall time and do not post guest actions. The
single-session comparison remains available through `focus`. Log session
boundaries and count `inspect.*` calls separately from desktop proposals.

### Writer-side screenshot check

In the paired 50 + 50 traces at `377dbbe`, the three solo typing posts
followed the source observation by 3466–4150 ms. The five posts with
coordinate assistance followed it by 2934–4198 ms. These are controller
timestamps. They show time for a focus change but cannot establish that
one occurred.

The revised `bound` profile records `checkTyping: true` at boot and starts the
hash-pinned operator with `--check-typing`. Use matching client and
operator revisions. After receiving a fresh typing proposal the writer
compares the live screenshot with the reviewed JPEG, even after a pointer
check. This uses one of the eight permitted auxiliary reads. Disclose the
extra read when reporting results. The actor receives no new pixels.

* A changed image or exhausted budget ends the attempt with zero reward
  and no new environment step. The controller records a refusal without
  adding a write to history. An unknown result is an error. Never replay it.
* A matching image permits one submission. A change after the comparison
  is possible. Treat `post`, environment step and successful task as
  separate events.
* After an explicit unclear role and an unchanged wait, one subsequent
  typing request can be refused without repeating the review. Other input
  or changed pixels clear that hint. Missing, malformed or multiple calls
  are unavailable. No cached role authorizes a write.
* `verified_stats.py --flow --stops` checks the verdict sequence and
  reports withheld writes and terminal causes. Historical runs leave
  these new counters empty because they lack that distinction.

The isolated Chromium check uses scripted Pi proposals and keyboard input.
Each arm starts with the same image for each of 20 layouts. A separate
judge reads the fields after the actor closes. Reproduce with Playwright
1.61.1 and its Chromium installed locally.

```sh
FD_FOCUS_PLAYWRIGHT="$(node -p 'require.resolve("playwright")')" \
  node --test --test-name-pattern='writer-side view' tests/verified.test.cjs
```

| Disturbance before typing | Reference | With comparison |
| --- | --- | --- |
| None | 20/20 correct | 20/20 correct |
| Tab with visible focus outline | 20/20 wrong field | 20/20 withheld |
| Unrelated text changes | 20/20 correct | 20/20 withheld |
| Tab without visible focus change | 20/20 wrong field | 20/20 wrong field |

Across 80 checks on one Mac, local capture and comparison took 25.1 ms
P50 and 40.7 ms P95. These controls measure the guard only. Identical
pixels cannot prove field identity, and unrelated redraws can block valid
input. Report both failures separately from live model and VM results.

The actor also gets at most two fixed review prompts per context on two
consecutive idle units with all receipts applied. On an identical image,
the third ineffective combination is refused, as with clicks. Plain keys
and waits remain repeatable. Pixel equality can miss a loop when a clock
changes. A screen can change while the actor reviews a screenshot. The
role estimate cannot verify app identity or distinguish all dialog types.
Keep this profile on disposable guests.

To test field recognition alone, run
`node benchmarks/slot-probe.cjs screen.jpg --field`. The [eight development
observations](focus-read.csv) matched visual review in this small sample.
One positive example is a workspace file picker, which need not be the
correct picker for the user's goal. This measures broad visible roles,
without an OS focus query. The same images informed label normalization.
The read latency excludes closing and restoring the actor.

The follow-up guard remembers up to four screenshot digests per repeated
shortcut. A wait can produce a different image (for instance a blinking
caret) without making the previous key effective. After two unchanged
results, an identical shortcut on a previously seen ineffective scene is
refused. A new screen stays eligible. Another active input or a visible
shortcut effect clears that history. On the first decision after field
review, the controller refuses repeating the previous shortcut until the
next accepted guest step. The actor supplies the entire input string.
The controller never assembles a path from task text. The diagnostic
file-role prompt and file-only reminder have been retired. Treat previous
development runs as separate from the uniform field policy.

### Optional focus handoff

Use `FD_OSWORLD_STEP_HISTORY=1` with `FD_OSWORLD_POLICY=bound` in a new
run directory. This opt-in changes the actor fingerprint. On a focus
review the replacement actor gets counts of confirmed inputs, waits,
visible changes, declines and typing steps, the last typing step and role,
and the pending destination role. The blind field reader gets none of this.
The counters convey observed events only. A changed image cannot prove success.

The first valid typing purpose stays fixed through refusal, passive waits
and ineffective clicks. A completed typing step or a click or key that
changes the image clears it. Every new write still needs independent
review and a fresh proposal. An unrelated screen change can coincide with
input, and two fields can share a role. This check cannot establish identity.

With `--flow`, the frozen `377dbbe` pilot shows 13/37 solo and 5/22 assisted
focus reviews after more than five steps. A prior typing step had disappeared
entirely from the five labels in 0/37 and 1/22 respectively. The original
logs do not reveal intent drift. `redirects_blocked` stays empty for runs
without the feature. These counts measure how often the limit mattered.

To repeat the scripted control, set `FD_HISTORY_PLAYWRIGHT` to an absolute
Playwright module path with Chromium installed and run
`node --test --test-name-pattern='offline Chromium focus handoff' tests/verified.test.cjs`.
It alternates both settings over 20 pairs of identical starting screens
with random text, using synthetic proposals and real browser input.

## Summarizing diagnostics

Run `python3 benchmarks/verified_stats.py --run trial-01 REVISION DIRECTORY`.
Repeat the three-argument `--run` option for each attempt. Supply an anonymous
label and the tested controller revision. Use only trusted local event logs.
Keep the private trial directories outside Git. The CSV records counts and
timing, omitting raw keys, text, images, file paths and provider IDs.
A proposal counts even if Pi refuses it. Applied counts include receipts
for refusals and extra calls. Inspection calls have their own counters.
The screenshot client follows the [Omni lock-step protocol](https://sgl-project.github.io/sglang-omni/cookbook/minicpm_o_5_5.html).
It buffers replies until `sglang.unit.done`, then sends each result in
proposal order. A refusal cannot pass an unresolved action. New screenshots
and a normal end require all admitted results to have been sent. Cancellation
closes the connection without inventing an outcome. Live streaming keeps
its independent timing. For the primary actor, count completed units with
multiple admitted calls, results before the unit boundary, and results sent
ahead of an earlier outstanding call. Malformed arguments also need replies.
These counts can overlap. Call IDs are used only within a connection.

Add `--stops` to separate the last decision marker from the operator's
`timeout` status. The wrapper records that status when the actor stops
without a next action. It does not prove a network timeout. The marker
resets after each post and ignores final receipt drain events. A
`reminder_at_close` means that the actor logged an idle reminder on the
last candidate-free decision. `idle_only` means the step contained only
candidate-free decision markers and optional reminders. These are
observable events, not a diagnosis of model internals. Follow-up checks,
matching views and subsequent posts are counted separately from reward.

The [first 13 complete pairs](verified-early-stops.csv) of the ongoing
377dbbe run are a development checkpoint. Both tracks use four slices,
the bound policy, grouped tools and pre-pointer checks. The source
operator is frozen without the extra decision. Solo had 0/13 positive
rewards and nine local stops. The coordinate-assisted track had 1/13
and eight stops. Of 17 stops, seven ended with idle markers alone,
three with a reminder on the final decision and three with invalid
pointer or key formats. Two stopped on a changed scene, one on an
unconfirmed target and one on repetition without a visible effect.
Eight solo and six assisted attempts stopped before the first post.
All 29 tool calls in that subset had applied receipts. This includes
refusals and discarded proposals. The prefix is not a cohort score.

Add `--batches` to count waits that shared a decision unit with at
least one pointer, keyboard, typing or scroll proposal refused as
`one_action_per_step`. Count each such wait once. Check the next
primary unit on the same connection for a new input proposal, including
proposals refused again. Separately find the next post in the episode,
which may occur several units later. A post can be a wait or termination.
The audit never exports tool arguments, infers equivalent intent from
tool names or executes a deferred proposal.

[First 16 assignments per track](verified-wait-batches.csv), pinned
at `377dbbe`, include all 32 attempts. These overlap the earlier prefix.

| Track | Positive reward | Applied / calls | Waits with refused input / waits | Next unit proposed input | Next post input / wait / end or none | New proposal AND next post wait |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Solo | 0/16 | 441/441 | 47/50 | 43/47 | 22 / 23 / 2 | 20/47 |
| Coordinate assistance | 1/16 | 323/323 | 5/12 | 5/5 | 4 / 0 / 1 | 0/5 |

The 47 solo events came from six assignments, including 16 from one.
The 20 overlaps show why a visible wait can coexist with a new proposal.
They do not establish whether any refused input would have been valid,
safe to issue later, or useful. The assisted track's assignment 16
hit the guest readiness deadline before its first screenshot. The
recorded zero and setup error remain in the denominator. Both prefixes
were checked against the frozen plans and event logs before continuing
at assignment 17. No assignment was rerun. This is an interim diagnostic.

Add `--flow` to classify every `no_call` marker. [The first pilot](verified-pilot-01-flow.csv)
had 68 such markers across 50 attempts. The columns partition these
markers, not attempts, and a connection can span many units.

| Context of the missing candidate | Units |
| --- | ---: |
| Before any result sent on this connection | 31 |
| Applied results for posted actions only | 17 |
| Applied results for refusals only | 2 |
| Both posted and refused | 6 |
| A proposal or rejected argument was seen but no candidate was delivered | 0 |
| Other, including later idle units with no matching receipt | 12 |

Match each applied event to a result by call ID and to a completed
unit by the provider's unit ID, within the same connection. A refusal may
include a discarded extra call. A new connection after focus inspection
starts cold, even mid-task. Unmatched flags stay unattributed. A unit with
no candidate can be followed by a successful action. These counts do not
diagnose token generation or establish that a receipt caused a pause.
Only decision snapshots generate `no_call`. Ignore the read-only inspection
stream and final drain. The same flag reports view comparisons, mismatches,
location replies and null points without exporting target descriptions or
coordinates. Leave the flag off to reproduce the original CSV schema.

The flow report also separates the client interval from the first desktop
to the last model connection closing, and the tail between that close and
the final result. The tail may include settlement, evaluator downloads
and guest shutdown. Older logs cannot separate these phases.

The original pilot had a client desktop-to-close P50 / P95 of
120,686 / 176,201 ms on its 15 evaluated trials and 8,040 / 72,361 ms on
the 35 local timeouts. The corresponding close-to-result tails were
29,218 / 41,237 ms and 3,031 / 3,754 ms. Both intervals include failed
attempts. A short time to a local timeout is not evidence of better speed.

New operators return five monotonic durations only in the final result.
Setup starts before guest creation and includes reset and the first
screenshot. Interaction includes connection, proposal, tool and step
latency through the terminal message. Settlement is the upstream 20-second
wait. Evaluation covers the unmodified scorer, including any reference
downloads. Cleanup covers leaving the guest context. An unevaluated local
timeout has no settlement or evaluation duration. Do not add the client
intervals to the operator durations. They overlap, and their clocks are
independent. Missing samples stay blank.

The optional [screen review experiment](slot-probe.md#pointer-hit-audit)
is disabled for the standard operator. A second
consecutive wait on identical pixels can attach a single `check_goal` hint
to its real result. After a confirmed pointer input with unchanged pixels,
Pi can withhold one finish proposal and ask the model to reassess. A later
change during a wait or an intervening input retires the earlier observation.
Both limits apply per connection. No additional input is issued by a review.
The next decision uses the current observation, which can be the same image.
The actor can still finish incorrectly. Only the separate evaluator scores it.
Retired proposals never reach the dispatcher. Failed comparisons include
timeouts, even when the model connection closes cleanly.

The isolated [last-click experiment](pointer-review.md) compares a one-frame
pointer cue with matched JPEG encoding. Neither arm is used to score OSWorld.

The first-post clock starts when the operator supplies the initial desktop.
It includes session startup and can end on WAIT. The separate input clock
ends on the first keyboard or mouse submission with a matching environment
step. It excludes WAIT, DONE and FAIL. A third clock ends at the first
changed observation following such input. A change may be unrelated. If no
qualifying event occurred the clock stays blank. On timeout, final refusal
and no-candidate counts cover only the last unadvanced step. A malformed
argument can also leave a unit without a candidate. These counts overlap.
Inter-step delays start at
the previous observation and end at the next posted attempt. They include
any renewed context or retries. P50 is the median and P95 uses nearest
rank. These are within-run latencies. Neither is the time to a verified
effect. Total elapsed time includes VM startup, settlement and teardown.
Use the [cohort scorer](README.md) separately for official rewards.

In the bound profile, every field type now receives the same
`field_pending` status after typing. No shortcut, path format, confirmation
or next action is supplied. The model examines the next screen. A subsequent DONE still requires
the upstream evaluator. In a single episode the last four distinct role
observations can veto a conflicting destination on byte-identical screenshots.
A cache match cannot grant a write, and an unknown role is not cached.
Private audit mode also distinguishes Enter, Escape, Tab and navigation arrows
without recording literal text.

See [the editor and GIMP trials](focus-results.md) for per-attempt timings,
field-check overhead, failures and independent file checks.

### Paired pilot protocol

The [trial totals](verified-starts.csv) and [receipt groups](verified-receipts.csv)
use the frozen order in `verified_batch.py`. Match a solo row and an
assisted row by their one-based suffix. This is a separate pilot from
`aff8cbd`. It includes the previously reported prefixes at `377dbbe`.
Do not add those prefixes to the denominator.

The trial CSV uses schema version 2. It preserves the original 23 columns
in order and appends `guest_network`, `typing_posts`, `view_mismatches`
and `schema_version`. The `revision` field identifies the frozen actor.
Both tracks use the same actor revision. Join on `trial` within this
export and avoid counting the earlier 25 pairs twice. Empty latency
fields indicate a missing event. A numeric zero is a measured latency.

The event counter in `verified_stats.decision_flow` counts
`pointer.checked` events with `same=false` for `view_mismatches`.
A check can fail before the first input. In this sample the nonzero
counts coincide with the `scene_changed` stop marker. Count each
affected trial once when reporting these failures.

Both tracks used MiniCPM-o 5.5 on the patched service, Pi, a new Ubuntu
guest with 2 GB RAM per attempt, 1920×1080 screenshots, four slices, the
bound policy, write checks and a live pointer check. The assisted track
used GUI-Owl 4B for coordinates only. It ran first on odd pairs and
second on even pairs. Each track had the same 41 internal and nine
user-network assignments. Each received the original text request.
The sessions had no audio prompts, semantic desktop access, extra
decision model or cold recovery. These timings cannot measure speech
or a continuous video feed.

Reproduce the actor with the lab setup above at `377dbbe`. Use
`FD_OSWORLD_RAM=2G FD_OSWORLD_POLICY=bound FD_OSWORLD_CHECK_POINTER=1`,
`--slices 4` and the two documented tracks. Advance one assignment at a
time with `--through`. After both reports close, use the read-only
pair check above on a checkout containing that command. Check the
original source independently. The first 12 hex digits of the actor
fingerprints were `67698a1598bc` and `a899ade51e3b`, respectively.
Both used operator `c073a20c164e`.

### Paired pilot results

**Solo passed 0/50. Coordinate assistance passed 1/50.** Each track
reached the upstream evaluator 11 times, on just five of the same
assignments. The only strict pass was assisted attempt 007. Its solo
counterpart timed out without a post. The other 49 pairs had no strict
pass in either arm. A single discordant pair cannot establish a reliable
benefit. These are incomplete evaluations of a fixed sample. The separate
360-assignment cohort remains unscored.

| Track | Strict | Evaluated | Local timeout | Error | Any input | Typing posts | Applied / results |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Solo | 0/50 | 11 | 39 | 0 | 29/50 | 3 | 1324/1324 |
| Coordinate-assisted | 1/50 | 11 | 37 | 2 | 30/50 | 5 | 1185/1188 |

The runner retained every first attempt. Assisted 016 failed before
desktop observation. Assisted 042 stopped after 21 steps with a realtime
timeout and three missing receipt confirmations. Both count as zero.
For internal and user networking respectively, evaluation coverage was
9/41 and 2/9 solo, 11/41 and 0/9 assisted. The pass was internal.

A local timeout means the actor stopped without a next step. The final
markers include 11 solo and 13 assisted idle-only stops, 10 and seven
view changes, and seven unconfirmed assisted targets. They describe the
last decision window, not a unique root cause. No early or out-of-order
results were observed. Successful delivery alone did not maintain progress.

| Track | First input P50 / P95 (n) | First changed observation P50 / P95 (n) |
| --- | ---: | ---: |
| Solo | 1514 / 5738 (29) | 4751.5 / 9604 (28) |
| Coordinate-assisted | 2340.5 / 8306 (30) | 5383 / 12187 (29) |

Times are milliseconds from the initial desktop observation, conditional
on the event occurring. P50 is the median and P95 uses nearest rank.
Only 21 pairs had input in both arms. Eight had it only solo, nine only
assisted and 12 in neither. The distributions cover different subsets.
A changed observation can be unrelated to the goal.

Across 150 waits sharing a unit with a refused input, the next unit
offered another input in 142 cases. The next post was an input 105 times,
another wait 39 times, and terminal or absent six times. The actor often
proposed something after feedback. A proposal alone gave no assurance
of an authorized action or a verified outcome. These counts do not
authorize executing a previously refused action.

### Receipt-bearing units and first inputs

Filter [attempt totals](verified-starts.csv) and [unit groups](verified-receipts.csv)
to suffixes 001 through 025 for this historical checkpoint at `377dbbe`.
These overlap the 13- and 16-pair prefixes. Attempt 16 on the assisted
track still counts as a setup error. This checkpoint cannot estimate
the complete Verified score. No outcome was replaced.

| Track | Positive reward | Input sent | No proposal | Proposals but no post | Wait only | Setup error |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Solo | 0/25 | 15 | 3 | 6 | 1 | 0 |
| Coordinate-assisted | 1/25 | 15 | 3 | 6 | 0 | 1 |

The first input P50 / P95 after desktop observation was 1514 / 6364 ms
solo and 2689 / 13809 ms assisted, conditional on the 15 attempts per
track with input. The first changed observation after an input arrived
at 5059.5 / 9604 ms (14 solo) and 6161 / 16652 ms (15 assisted). These
are screenshot steps including the guest wait. A pixel change can be
unrelated to the action. Neither timing measures speech response.

Run the two views separately, repeating `--run` for each completed attempt.

```sh
python3 benchmarks/verified_stats.py --flow --stops --batches --run solo-001 377dbbe "$RUN/solo/001"
python3 benchmarks/verified_stats.py --receipts --run solo-001 377dbbe "$RUN/solo/001"
```

The receipt view joins results by call ID and application by unit ID
inside one connection. The group describes the **previous** results.
The columns on the right describe the **current** unit. Several results
can land together. Count at most one proposal-bearing unit even when
multiple calls arrive. A malformed proposal is still a proposal.
A wait or termination counts as a post but neither is an input.

| Track | Receipts for | Receipts | Units | Proposed | Retired | Unmarked | Input | Wait | No candidate |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Solo | Posts only | 29 | 29 | 23 | 1 | 5 | 11 | 2 | 5 |
| Solo | Refusals only | 174 | 91 | 59 | 27 | 5 | 27 | 13 | 1 |
| Solo | Both | 423 | 169 | 159 | 4 | 6 | 78 | 44 | 6 |
| Assisted | Posts only | 33 | 33 | 18 | 1 | 14 | 8 | 6 | 12 |
| Assisted | Refusals only | 134 | 74 | 52 | 21 | 1 | 22 | 11 | 0 |
| Assisted | Both | 493 | 186 | 178 | 5 | 3 | 133 | 15 | 3 |

Proposed, retired and unmarked partition units. Input, wait and explicit
no-candidate markers are separate outcomes. None of these units posted
a terminal action. Retired proposals are outside input authority. Some
unmarked units were empty drains, so only an explicit `no_call` counts
as no candidate. `none` rows retain trials without receipts. Unit IDs
do not establish whether the model used a result before generating a
proposal.

All 1286 actor calls received applied receipts, with zero early or
out-of-order results. Of 77 waits sharing a unit with at least one refused
input, 71 had another input proposal in the next unit. The next post
was an input in 43 cases, a wait in 31 and terminal or absent in three.
Blindly retrying a write after silence would miss this distinction.
The operator and judge remain unchanged.

### A rejected finish and the following decision window

`--batches` also reports `finish_conflict_units`. A unit enters this
denominator only when the same connection records a rejected finish
with reason `conflicting_actions` and applies its receipt by call ID.
Starting with the receiving unit, count up to three decision units.
`finish_next_proposal` includes malformed proposals. `finish_three_idle`
requires three explicit `no_call` markers without proposals. A drain,
context boundary or early stop before either is `finish_incomplete`.
This measures observable events. It cannot establish token ordering
inside a decode unit, or prove the model understood the receipt.

Through the first 33 paired assignments at `377dbbe`, the solo track
had two such windows (15 and 17) and the coordinate-assisted track
had one (17). All three had three idle decisions. There were 840 and
955 applied actor receipts respectively. This pattern has limited
coverage. Across these 66 assignments, nine started with no proposals,
16 made proposals without a post, one posted only a wait and one had
a setup error. The independent guest checks awarded full credit to
zero solo and one assisted attempt. This fixed interim slice includes
every attempt in order. It is separate from the [controlled browser
comparison](finish-feedback.md).
