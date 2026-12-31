# MiniCPM-o 5.5 FC receipts for SGLang-Omni

These optional server changes target [SGLang-Omni b709d3a](https://github.com/sgl-project/sglang-omni/tree/b709d3a1515abbab37357a09f1ccf9c1a66d4654) (0.3.0). Both patches modify Apache-2.0 source files from that project. FlagDive distributes these changes under the [Apache License 2.0](LICENSE). The patches contain no weights or recorded media.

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

## Contract

- In FC mode, `session.updated.session.sglang.granted.tool_result_receipts` is true. The client keeps audio and video flowing while results are pending. It requires complete ordered receipts for a clean close.
- A validated result generates `conversation.item.added` with the original call ID and status `in_progress`. This confirms acceptance by the session.
- The thinker snapshots the IDs of the results encoded in its input event slot. The final output for that unit carries those IDs through the voice stage, including when the model is silent. A partial audio chunk cannot confirm a result. The gateway forwards `conversation.item.done` with status `completed` and `sglang.unit_id`. No tool payload is echoed.
- An accepted refusal is still a refusal. A receipt confirms consumption and carries no judgment about task success.
- After at least three idle units, the X11 controller may ask for a fresh decision once per session. It requires a consumed result, a current authorized window, an unchanged generation, and no outstanding action. A new proposal invalidates the previous reminder. The fixed system message supplies no answer, command arguments or recording. It cannot invoke Pi directly.
- Older Omni deployments keep their unconfirmed submission state. Only the 51278 trial profile with negotiated receipts and text injection can request the reminder.
