# A fresh decision before the first input

This experiment addresses #6. A proposal arriving after the ordinary
budget expires must never become an input during shutdown. Can the same
model make a usable **new** proposal if the representation of the allowed
controls changes? The default is still `grouped`.

## What stopped the earlier attempts?

Recounted the private event streams behind [the previous paired pilot](https://github.com/flagos-ai/FlagDive/pull/39)
at `377dbbe`. Each track has 50 fixed assignments. A post can be WAIT,
DONE or FAIL, so we also count accepted keyboard and pointer steps.
The [solo](opening-solo.csv) and [coordinate-assisted](opening-owl4b.csv)
tables retain setup errors, timeouts and zero rewards.

| Event | Solo | With GUI-Owl 4B |
| --- | ---: | ---: |
| Any post | 30/50 | 30/50 |
| At least one actual input | 29/50 | 30/50 |
| Posted despite one or more earlier refusals | 15/50 | 8/50 |
| No post, setup failed | 0 | 1 |
| No post, three idle decisions without a refusal | 6 | 5 |
| No post, focus review involved | 6 | 5 |
| No post, last rejection was a changed scene | 2 | 2 |
| No post, last rejection was a key | 3 | 1 |
| No post, last rejection was a pointer format | 3 | 0 |
| No post, last rejection was an unconfirmed target | 0 | 6 |

The no-post categories are exclusive. Focus review takes precedence over
the last refusal. All 28 remaining no-post attempts after excluding setup
and idle had a primary refusal. The table describes observable transitions,
not the internal cause of a model decision. A final key rejection can
follow a different error. The new policy checks the whole history.
The counts do not predict how often it will activate on a fresh machine.

Three solo trials started with one WAIT each (13,335 ms total). Six
assisted trials started with seven WAITs (30,314 ms total). The
`leading_wait_ms` field counts only consecutive initial WAIT intervals
between submission and confirmed return on the client clock. It excludes
later waits and gaps between steps. With no actual input, keep the wait
cost and leave first input latency blank. The remainder includes setup of
the actor, media handling, model processing and local checks.

## Policy

Use only for a submitted task on an isolated operator. Never run this
as a way of turning background audio or an unfinished request into work.

1. Start with the existing grouped pointer, ordinary three decisions,
   instruction, bound typing policy, Pi validation and input guards.
2. Consider one replacement only before any submitted step. Require
   silence or a history of successfully returned, allowlisted negative
   results for unsupported syntax or unconfirmed coordinates. A stale
   view, field inspection, previous submission (including WAIT), missing
   result, unknown dispatch outcome or cancellation prevents recovery.
3. Compare the active image, seal the first connection, drain outstanding
   calls and check that every old receipt was applied. Ignore everything
   generated during the drain. Verify the view again before reconnecting.
4. Give MiniCPM-o 5.5 the same task and bound instructions with five
   distinct mouse function names instead of a required kind argument.
   Pi uses the same declarations as the new connection. The same set
   of controls, permissions and optional locator remains available.
   No proposal, coordinates, prior text to type or call ID is carried over.
   Check the image again after connecting and before committing input.
5. The replacement gets one new decision opportunity. Typing still needs
   the usual separate focus inspection and a subsequent new proposal.
   The new vocabulary remains on subsequent steps. Keep the original
   eight view reads per step and the 30-step operator limit. The benchmark
   name, task identifier, target and evaluator do not control the policy.

A new connection, a different vocabulary and a new decision opportunity
change together. This comparison cannot isolate their individual effects.
A byte-identical image is a freshness check for this isolated VM. It does
not guarantee the absence of invisible application changes.

## Passive requests

[Twenty independent sessions](opening-passive.csv) used the four existing
English and Chinese requests to wait from [the cold-start probe](slot-probe.md#cold-start-proposals-on-a-clean-desktop),
five repetitions each. Every attempt used three initial screenshot units,
replaced the connection, and used a fourth unit. Zero tool calls, malformed
proposals or retired calls. This probe has no actuator, real focus changes
or live speech. It makes no claim about user takeover on a real microphone.

## Reproduction

Follow [the operator setup](verified.md) and retain the original review
sheet for every assignment. Keep the model service private and idle except
for this run. Run the static control separately with the clean desktop JPEG.

```sh
node tests/opening-silence.cjs "$IMAGE" 5
export FD_OSWORLD_RAM=2G FD_OSWORLD_POLICY=bound FD_OSWORLD_CHECK_POINTER=1
export FD_OSWORLD_INTERFACE=adaptive FD_OSWORLD_TRACK=solo
unset FD_OSWORLD_FOLLOWUP
python3 -B benchmarks/verified_batch.py "$UPSTREAM" --slices 4 \
  --review "$REVIEW" --out "$FRESH"
python3 -B benchmarks/osworld.py "$UPSTREAM" --score "$FRESH/outcomes.jsonl"
python3 -B benchmarks/opening_stats.py "$FRESH"
```

Use `--through N` on the last command only to inspect an already completed
prefix. The audit checks the profile and final event against each outcome.
It refuses missing rows and invalid transitions. It keeps task contents,
screens, call IDs and tool arguments out of the output. `start` classifies
the boundary before a post or a replacement attempt. `fresh_checks` counts
the handoff checks, excluding the final input check. `new_proposals` and
`new_refusals` cover the replacement up to the first post or termination.
All input and result counts are for the entire attempt. A different image
after posting is not evidence that the user's objective was achieved.
Only the independent upstream evaluator can supply a passing reward.
