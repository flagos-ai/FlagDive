# Can a clearer refusal restart a stalled decision?

A finish proposed with another action is ambiguous. FlagDive refuses
that claim, submits the individual outcomes in proposal order and
requires a fresh decision. This experiment changed only the content
of the rejected finish receipt. It added one fixed instruction to
check the new screen, submit finish alone if complete or choose one
action otherwise. No extra model request, replay, goal text, target
hint or permission was added. The peer action could itself be refused.

## Protocol

[All 40 attempts](browser-finish-feedback.csv) used 20 new layouts.
Each pair used the same seed, instruction and starting image in
independent offline Chromium contexts. The first arm alternated by
pair. Each user goal asked for two of eight shuffled options that
appeared after a two-second delay. The actor saw only the rendered
image and original English request. The same six-post cap included
waits and DONE. The driver polled pixels during a model-requested wait
in both arms. The page recorded changes but returned them to the
independent judge only after the actor closed.

The patched MiniCPM-o 5.5 service used a single screenshot with up to
four slices per silent 1000 ms unit. GUI-Owl 4B supplied coordinates
only. Pi validated proposals. No AX, microphone, continuous video,
additional decision model or M4 was used. The sessions ran during
guest setup gaps, separately from the [OSWorld pilot](verified.md).
These are development trials, outside both official leaderboards.

## Results

| Receipt | Exact final state | Correct / incorrect DONE | Three idle decisions after a mixed finish | First input P50 / P95 ms | Session P50 / P95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original | 20/20 | 5 / 0 | 12/12 | 3123 / 3637 | 6854.5 / 7131 |
| With explanation | 18/20 | 7 / 0 | 7/7 | 3123.5 / 3558 | 6609 / 8787 |

First input excludes waits and terminal posts. Times are measured from
actor startup, with the median and nearest-rank P95. Exact compares the
final selected set to the requested set independently of DONE. The
ledger stores a SHA-256 digest of the sorted selected labels encoded
as compact JSON. A correct state without a terminal post still counts
as exact. A changed frame alone never establishes success.

Both arms received 147/147 applied receipts. There were no malformed
arguments or stale locator refusals. All 84 pointer lookups returned a
point. A returned point does not imply that the action was appropriate.

Seven pairs had a mixed finish in both arms, five only in the control
and eight in neither. In all 19 affected sessions the final set was
correct despite three empty decisions following the rejection. None
recovered to a new proposal. The explanation was sent only after the
conflict. It cannot account for differences in how often a first
conflict occurred. The two extra DONE posts did not follow the new
feedback.

All 40 sessions reached the requested state at some point. In pairs
4 and 17 (zero-based), the experimental arm selected both targets,
waited and then clicked two other options. Neither received the
experimental message. The two losses therefore cannot be attributed
to the explanation either. The evidence supports neither a recovery
benefit nor a general latency claim.

The default runtime retains the original policy. The experimental
commit is kept for replication. Termination needs to distinguish
unverified silence from an incorrect outcome. Forcing more input
on every quiet turn risks disturbing an already correct state.

## Reproduction

The [frozen experiment](https://github.com/flagos-ai/FlagDive/pull/34/commits/dc6c62ea73852dbdb823aff857db6c381c8073c1)
contains both arms. In an isolated checkout with the snapshot runner,
local Playwright driver and both model services configured as in the
[coordinate comparison](slot-probe.md#coordinate-assistance-on-the-delayed-forms), run each CSV row in order.
Use the seed column and the mode column (`off` or `explain`).

```sh
git fetch https://github.com/flagos-ai/FlagDive.git refs/pull/34/head
git switch --detach dc6c62ea73852dbdb823aff857db6c381c8073c1
npm ci --ignore-scripts
node tests/browser-options.cjs "$PW" "$SEED" grouped 4 observeWait owl4b loading 6 none "$MODE"
```

Check the published data on the reporting revision with
`node --test tests/verified.test.cjs`. The test reconstructs the goal
from each seed and checks the paired starting images, receipt totals
and terminal batches. The last `drain` units are excluded from the
three-empty-unit count. The diagnostic does not recover model tokens
or distinguish a learned stopping decision from a service-side issue.
