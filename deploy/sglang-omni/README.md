# MiniCPM-o 5.5 FC receipts for SGLang-Omni

These optional server changes target [SGLang-Omni b709d3a](https://github.com/sgl-project/sglang-omni/tree/b709d3a1515abbab37357a09f1ccf9c1a66d4654) (0.3.0). The patches modify Apache-2.0 source files from that project. FlagDive distributes these changes under the [Apache License 2.0](LICENSE). The patches contain no weights or recorded media.

## Install in a separate checkout

From the FlagDive repository root, set `OMNI_SOURCE` to an existing upstream repository and `STAGE` to a new worktree path. Use the target service's Python environment with the upstream test dependencies available.

```sh
PATCHES="$PWD/deploy/sglang-omni"
git -C "$OMNI_SOURCE" worktree add --detach "$STAGE" b709d3a1515abbab37357a09f1ccf9c1a66d4654
cd "$STAGE"
git apply --check "$PATCHES/minicpm-o-fc-fsm.patch"
git apply "$PATCHES/minicpm-o-fc-fsm.patch"
git apply --check "$PATCHES/receipts.patch"
git apply "$PATCHES/receipts.patch"
export PYTHONPATH="$STAGE:$STAGE/tests/unit_test/minicpm_o:${PYTHONPATH:-}"
python3 -m pytest -q "$PATCHES/test_receipts.py" \
  tests/unit_test/minicpm_o/test_fc_duplex.py \
  tests/unit_test/minicpm_o/test_delegate_calls.py \
  tests/unit_test/minicpm_o/test_realtime_session_params.py
```

The first patch implements per-state sampling constraints, including nonempty tool payloads and continuation across unit boundaries. Skip that patch if the checkout already contains it. The second adds receipt events and renders the existing text injection queue as standalone events for FC. It leaves the sampler, session instructions, reference audio and post-audio tool schema intact.

Keep the previous service tree and launch command for rollback. Start the existing Realtime deployment with the staged tree first on its Python path, outside any other source tree. Keep the existing FC config, checkpoint and GPU assignment. Configure the gateway's loopback port 51278 and deploy the matching [Omni receiver](../../scripts/x11/README.md#paired-x11-trials-on-two-realtime-profiles) before running the X11 trials. To roll back, drain sessions and restart with the previous tree and receiver. There is no additional inference process or client dependency.

## Optional experiment with a closed tool wrapper

Keep the regular worker unchanged. In an isolated copy after the two FC
patches, the following checks run against the same upstream test utilities.

```sh
git apply --check "$PATCHES/fc-yield.patch"
git apply "$PATCHES/fc-yield.patch"
PYTHONPATH="$PWD/tests/unit_test/minicpm_o${PYTHONPATH:+:$PYTHONPATH}" \
  python3 -B -m pytest -q "$PATCHES/test_yield.py" tests/unit_test/minicpm_o/test_fc_duplex.py
```

Set `FLAGDIVE_FC_YIELD_AFTER_TOOL=1` **only on the experimental worker**
before launch. The server advertises `sglang.granted.fc_yield_after_tool`
when this mode and the receipt extension are active. A missing grant
means the ordinary mode. Clients need no new request fields. Unset the
variable and restart that worker to restore the original sampling.

With the switch enabled the next legal token after a closed tool wrapper
is the non-spoken end marker. The checkpoint can still choose no action,
continue an unfinished tool across units, or emit multiple functions
inside one wrapper. No generated payload is truncated or executed by the
server. This controls a decoder boundary. It cannot guarantee receipt
consumption, fresh video or an accurate completion decision. Keep the Pi
and operator checks. See the [paired results](../../benchmarks/wrapper-yield.md)
before enabling this on a different workload.

## Contract

- In FC mode, `session.updated.session.sglang.granted.tool_result_receipts` is true. The client keeps audio and video flowing while results are pending. It requires complete ordered receipts for a clean close.
- A validated result generates `conversation.item.added` with the original call ID and status `in_progress`. This confirms acceptance by the session.
- The thinker snapshots the IDs of the results encoded in its input event slot. The final output for that unit carries those IDs through the voice stage, including when the model is silent. A partial audio chunk cannot confirm a result. The gateway forwards `conversation.item.done` with status `completed` and `sglang.unit_id`. No tool payload is echoed.
- An accepted refusal is still a refusal. A receipt confirms consumption and carries no judgment about task success.
- On the isolated recorded X11 path, the v2 receiver accepts one fixed `rtc.speech_end` marker when an untouched task has no fresh proposal. The client waits for the final PCM unit, a new delivered frame in the same authorized view and consumption of outstanding tool results. It gives normal first calls 2.4 seconds of media time unless a proposal was refused during speech. Eligibility expires after four seconds. A new proposal or changed view retires the marker. A model response cancellation still retires old inputs. No command, coordinates, user text or audio are replayed.
- Independently, after at least three idle seconds of processed media, the X11 controller may ask for a fresh decision once per session. It requires a consumed result, a current authorized window, an unchanged generation, and no outstanding action. A new proposal invalidates the previous reminder. The fixed system message supplies no answer, command arguments or recording. It cannot invoke Pi directly.
- Older Omni deployments keep their unconfirmed submission state. Only an Omni trial profile with negotiated receipts and text injection can request the reminder.

## Optional offline call counters

For a **disposable, single-tenant test worker only**, apply
`fc-counters.patch` after the two FC patches. Keep the original service
running separately. Create an empty owner-only file on a private writable
mount and set `FLAGDIVE_FC_COUNTERS` to its absolute path at worker launch.
Leave the variable unset in normal operation. The observer runs after
parsing and before projection. It does not change sampling or input grants.

The counters record wrapper boundaries, aborts, budget stops, outstanding
wrappers, explicit no-action decisions, parsed calls and consumed result
counts for a native unit. They omit token IDs, operands, speech and pixels.
A truncated digest of the ephemeral session ID pairs the two sides.
Keep even the pseudonymous raw files private. Never write to a shared
worker log or use these diagnostics as input to the model.

On the [isolated transfer controller](../../benchmarks/cold-recovery.md#reproduction)
set `FD_TRACE_SLOTS=1` and save each trial's stdout separately. After
stopping the worker, copy its counters to the private lab and run:

```sh
python3 -B benchmarks/slot_audit.py "$LAB/counters.jsonl" "$LAB"/trial-*.jsonl
```

Equal tensor-parallel reports count once. Conflicting duplicates, missing
units and reused client sessions invalidate the comparison. Compare the
server's parsed count with all completed calls on the wire, including
read-only focus checks and retired drain proposals. Counts in the primary
actor log alone exclude those auxiliary sessions. Separately count Pi
dispatches on a reserved observation following a withheld finish.
`reserve_no_action` requires an applied result, matching wire counts and
an explicit no-action mark without a new tool wrapper. A pending wrapper
or a delivery mismatch has its own outcome. No receipt proves that a
task is complete.

## Isolated native unit experiment

Keep the 1000 ms service and receiver unchanged. Use **another** staged copy of the pinned tree with the two patches above, the same FC configuration and a read-only mount of the same weights. Reserve an independent GPU pair. In that copy:

```sh
git apply --check "$PATCHES/short-units.patch"
git apply "$PATCHES/short-units.patch"
export FLAGDIVE_UNIT_MS=500
export PYTHONPATH="$PWD:${PYTHONPATH:-}"
python3 -m sglang_omni.cli serve --config "$FC_CONFIG" --host 127.0.0.1 \
  --port 51281 --model-name MiniCPM-o-5_5 --enable-realtime
```

Set the process environment **before** starting workers. Restart only the experimental instance for 200 or 100 ms. The patch changes the native audio window and retains 35 ms of first-chunk context. It does not retrain the checkpoint or retune speech, token budgets or context limits. Frequency, audio comprehension and FC accuracy can change independently.

Forward the experimental service to loopback port 51281 at the RTC gateway. Install [peer.py](../../FlagDive/rtc/peer.py) as `peer-omni-v4.py` for both Omni profiles. Keep earlier receivers alongside it for rollback. For the [isolated X11 trials](../../scripts/x11/README.md), set:

```sh
export FLAGDIVE_X11_PROFILE=omni FLAGDIVE_X11_GROUNDING=1
export FLAGDIVE_X11_UNIT_MS=500
unset FLAGDIVE_X11_OWL
```

The client negotiates 5, 2 or 1 frames per 500, 200 or 100 ms unit, respectively. It still sends one video sample every 100 ms and a PCM packet every 20 ms. A mismatched grant, clock or drain fails the trial. To return to the control on port 51278, unset `FLAGDIVE_X11_UNIT_MS`. Keep the recorded PCM and its alignment fixed for paired trials. Report completed media units, native tool calls, posted inputs and verified outcomes separately. A listen/speak decision can occur with no desktop action.

### Install the Mac overlap profile

For the [Mac voice trials](../../bench/overlap.md), put the matching RTC peer in the same private gateway directory as v4, named `peer-omni-mac-v1.py`. This opt-in receiver adds two fixed prompts for a verified source and an unfinished document at speech end. It connects to the same 51278 service. Other trials retain the v4 receiver.
