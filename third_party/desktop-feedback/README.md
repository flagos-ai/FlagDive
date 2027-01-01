# Desktop feedback

Small desktop feedback routines adapted for CommonJS. The rest of FlagDive keeps its existing license. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

- [CPM-o Desktop, LivePilot recovery](https://github.com/OpenBMB/CPM-o-Desktop/blob/main/packages/core/src/plugins/cua/livepilot/recovery.py), Git blob `8f11939689d0d7beef7bac530e3c6228e5c1ab0b11cbbf61841fea17f55b259a`. Adapted the bounded before/action/after history and blocked transitions for single navigation commands. FlagDive computes state signatures locally and never feeds them back as actions.
- [SkydiveLight, ActionFeedback](https://github.com/skydivelight/SkydiveLight/blob/main/server/actions/feedback.py), Git blob `0f9253a5c9bbec453733f805c46edef3bfcf7ee1`. Adapted the version watermark and retention of unacknowledged outcomes for a serial executor. FlagDive maps each result to a native Realtime call ID. Acknowledgment indicates consumption only.

No upstream worker, backend model, desktop service or Python dependency is started.

## Guard resolution

[guard.cjs](guard.cjs) adapts the priority and category handling of
[FlagScale-Agent GuardRegistry](https://github.com/flagos-ai/FlagScale-Agent/blob/463063ae3ff76fc3db29a066865ac784991e0909/flagscale_agent/react/guard/__init__.py#L181-L235)
under Apache-2.0. The caller orders checks and supplies local facts only.
Escalation retires the proposal, a block withholds it, and either suppresses
all hints. At most one hint per category survives. FlagDive omits overrides
and keeps the independent verifier outside model control.

The live and screenshot clients also use a small adaptation of
[SkydiveLight ActionFeedback.report](https://github.com/skydivelight/SkydiveLight/blob/bbde0216af2f217e49856f5e058f793c2f0db7cb/server/actions/feedback.py#L45-L56)
in `history.cjs`. FlagDive uses the native unit boundary and the per-call
Realtime ledger for the closed and pending checks. It refuses mixed finish
and action proposals. A service without explicit acknowledgments leaves sent
results unconfirmed. A clean stop is never evidence that the task passed.
Each native unit has its own conflict marker. A mixed finish invalidates
outstanding, unsubmitted inputs in the same unit. A release can still end a
driver-owned lease. Nothing rewrites the history of an already posted input.

## Incremental actions

Two small adaptations in [stream.cjs](stream.cjs) keep the provider's native function-call boundaries.

- [Valen-Skydive, observeAfterInput](https://github.com/Valen-Team/Valen-Skydive/blob/8a688622415578dbceab9693b37a0c119ae222e1/src/session.mjs#L642-L689), Apache-2.0. The bounded observation loop uses Node's cancellable timers, a caller-supplied native evidence predicate and an optional polling schedule for passive waits. It returns no sample on exhaustion. No host or planner dependency.
- [Walid Freefall, _same_actions](https://github.com/walidboulanouar/freefall/blob/fa158a33c32015ba89e0bc81e23e38678ca09824/src/freefall/brain/recover.py#L184-L188), [MIT](FREEFALL-LICENSE). The Python turn comparison now takes single canonical action keys. FlagDive tracks confirmed non-progress only and clears history on verified change.
