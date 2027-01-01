# Speech and tool-slot diagnostic

[Raw counts for every session](slot-probe.csv). Open a private loopback
forward to the same patched service as the [screenshot client](verified.md).
Use only a clean, non-personal Ubuntu desktop JPEG up to 524288 bytes.
Run the following five times, preserving all rows separately.

```sh
node benchmarks/slot-probe.cjs path/to/clean-lab-desktop.jpg
```

No operator is connected. No clicks are executed. Every complete proposal
receives a negative dry-run result. Each fresh session has the same four
observations with silence as PCM input. A fifth unit is allowed only for
draining tool receipts with further inputs disabled. Output audio is counted
and discarded. Durations measure local session-ready to first proposal.
Wall time per submitted unit can be shorter than one second. This does not
measure microphone, live video, Pi execution or task completion.

The two requests ask to wait without tools or to click an icon once. Both
use identical declarations and input channel. The baseline uses the existing
screenshot instruction. The other instruction explicitly names the model's
input and non-spoken slots, asks for no_action during waiting and one tool
call followed by a slot boundary when acting. The wording varies as a whole.
Quiet mode sets force_listen_count to 96. Zero allows the model to decide
whether to speak. This varies the sampling constraint, not an audio mute.
The desktop JPEG digest was
`737aad5f556609361ea3163ce36414e635afb09ee68b8d7377a0d128e3826078`.

All 20 idle sessions produced no tools or speech. In the other 20 sessions
the first call was a click. Results below cover only that click request.
P95 uses nearest rank, the maximum here.

| Instruction | Quiet | Multiple proposals in first unit | P50 / P95 ms | Later proposals | Generated audio packets |
| --- | --- | ---: | ---: | ---: | ---: |
| Baseline | yes | 5/5 | 459 / 497 | 0 | 0 |
| Baseline | no | 5/5 | 458 / 501 | 0 | 0 |
| Slots | yes | 0/5 | 405 / 407 | 2 | 0 |
| Slots | no | 0/5 | 428 / 488 | 0 | 18 |

The baseline emitted click and wait together. The explicit policy emitted a
single initial click, though two quiet sessions proposed another click after
a refusal. There is no evidence here that speech alone caused stalls.
The sample is small, order was fixed, the desktop was static and all inputs
were refused. Retain Pi arbitration, verification and terminal guards. Do
not treat these probes as successful actions or benchmark trials.
