# Desktop feedback

Two small Apache-2.0 routines ported from Python to CommonJS. The rest of FlagDive keeps its existing license. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

- [CPM-o Desktop, LivePilot recovery](https://github.com/OpenBMB/CPM-o-Desktop/blob/main/packages/core/src/plugins/cua/livepilot/recovery.py), Git blob `8f11939689d0d7beef7bac530e3c6228e5c1ab0b11cbbf61841fea17f55b259a`. Adapted the bounded before/action/after history and blocked transitions for single navigation commands. FlagDive computes state signatures locally and never feeds them back as actions.
- [SkydiveLight, ActionFeedback](https://github.com/skydivelight/SkydiveLight/blob/main/server/actions/feedback.py), Git blob `0f9253a5c9bbec453733f805c46edef3bfcf7ee1`. Adapted the version watermark and retention of unacknowledged outcomes for a serial executor. FlagDive maps each result to a native Realtime call ID. Acknowledgment indicates consumption only.

No upstream worker, backend model, desktop service or Python dependency is started.
