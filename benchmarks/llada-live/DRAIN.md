# Control latency during speech

In the adapted C-X arm, waiting for the next microphone packet can delay
a **control** delegation even after Live has started to respond. We
measured a bounded flush on the isolated [Indexed editor](LITERAL.md).
This is a change to the experimental adapter. The official web server
and checkpoints remain unmodified.

## Method

Use the [same sources and pins](README.md), original speaker, 400 ms
16 kHz input, 20 ms local gate, playback clock, literal opening, aligned
control input and independent checks. The experiment starts with a
synthetic Mandarin recording and a blank Mousepad document on an isolated
X11 desktop. A second recording interrupts software playout. A third
recording, triggered by verification of the third saved line, revises it
or cancels. Pi is the only writer. Venus chooses the actual calls and
arguments from a constrained editor schema and fresh screenshots from
a 10 Hz camera. These experiments do not measure physical playback,
a microphone, macOS, unrestricted GUI control or unseen tasks.

* **Warm** keeps waiting for real input after each control response
  fragment. The alternate-recording block runs first, starting cold.
  Both first-use trials and their queue delays are retained.
* **Drain** uses the zero tail from the pinned
  [official WAV reader](https://github.com/inclusionAI/LLaDA3.0-Live/blob/4b77a081c4961773ef9ccb68ee59fcdae41bf46e/hf/hf_duplex.py#L52-L68)
  on a disposable control session. Only a response without an error
  or closed delegation on the packet covering local quiet is eligible.
  The real input through this point must arrive first. Give the same
  Live session at most two silent steps without waiting for another
  transport tick. The speaker and original GUI session receive no
  padding. Neither tail counts toward media coverage.
* Never issue an action based on a fragment. Exhausting both steps
  without closure rejects the control. A returning hot tick while
  classification is held stops the job. The existing revision and
  readback checks still apply. This is a deliberate limitation for
  mid-sentence pauses. The routine does not reconstruct missing speech
  or automatically reconnect a user who continues a segmented phrase.
  The extra GPU work is synchronous on the existing single thinker.
  Check the queue of the following packet, not just the time to closure.

We ran alternate Warm, original Warm, original Drain, alternate Drain
and Drain cancel, in this order, in one isolated service lifetime.
Each block uses five new documents. The policy is fixed at `13d2c62`.
The local follow-up `6253e00` hardens a read-only retry on HTTP 500.
It was **not** staged for these trials. Read all times as nearest-rank
P50 / P95 in milliseconds. P95 is the maximum of five.

## Paired desktop results

[Per-turn timing breakdown](drain-latency.csv). Times start at the
end of the corresponding recording. Each edit requires disk readback.
Resume measures the next correct new line. End means verified finish
or cancellation, measured from the third recording. All applicable
timing cells have five observations. Cancellation has no second edit.

| Series | No recovery → strict | Edit 1 | Resume 1 | Edit 2 | Resume 2 | End |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [Warm alternate](duet-warm-other.csv) | 3 → 5 / 5 | 2153 / 5305 | 3025 / 5879 | 2265 / 2487 | 2809 / 3041 | 3090 / 3402 |
| [Warm](duet-warm.csv) | 5 → 5 / 5 | 2522 / 2612 | 3087 / 3175 | 1784 / 2298 | 2319 / 2850 | 2681 / 3242 |
| [Drain](duet-drain.csv) | 5 → 5 / 5 | 1954 / 2165 | 2486 / 2678 | 1474 / 1706 | 2051 / 2258 | 2491 / 2539 |
| [Drain alternate](duet-drain-other.csv) | 5 → 5 / 5 | 2045 / 2201 | 2591 / 2780 | 1707 / 1815 | 2297 / 2400 | 2585 / 2744 |
| [Drain cancel](duet-drain-stop.csv) | 5 → 5 / 5 | 1952 / 2166 | 2498 / 2671 | — | — | 1416 / 1603 |

For the original task all five matched pairs improved on both edits
and both resumptions. The median within-pair savings were 566 and
601 ms on the first edit and resumption, then 323 and 289 ms on the
second. Medians of pairwise changes need not equal the differences
between column medians. The first packet of speech after the opening
had the same median of 896 ms in each original block. Software sink
start was 1115 ms in both. Onset to sink hold was 40 / 40 ms in both.
The speaker was already muted at the second correction. Drain fenced
writes in 40 / 40 and 40 / 41 ms. No original-task success rate gain
is supported by this comparison.

On alternate openings all five first resumptions were faster and
four of five second resumptions were faster. The fifth second
resumption took 80 ms longer. The first Warm alternate route took
3449 ms on cold services. Trial 4 rejected a continuation outside its
scope. Trial 5 saw HTTP 500 on the second revision, with a matching
vLLM multimodal cache miss. Both recovered using fresh decisions.
The remaining arms required no recovery. Different packet phases,
startup cost, cache behavior and small repeated samples confound
the comparison. No separate warm cancel arm was run.

## What moved

Each first revision used two accelerated silent steps and each second
control used one. On the original task the end of the first change
recording to closed delegation fell from 1851 / 1933 to 1270 / 1494.
The median nominal wait for the endpoint packet changed from 620 to
600 ms. The extra two steps cost 226 / 283 ms of inference. In
exchange, the control lane closed without waiting for later real input
packets.

The table covers the first revision. Processing spans the nominal
400 ms endpoint boundary through receipt of its response. Extra spans
that response through the start of routing. The two queue columns
report the thinker queue wait on subsequent real packets. Peak is the
maximum queue wait per trial over the active trace. Values round to
the nearest millisecond.

| Series | Processing | Extra | Next queue | Queue two packets later | Peak |
| --- | ---: | ---: | ---: | ---: | ---: |
| warm-other | 269 / 354 | 796 / 814 | 0 / 0 | 37 / 65 | 80 / 1259 |
| warm | 272 / 354 | 802 / 818 | 0 / 0 | 37 / 58 | 128 / 162 |
| drain | 495 / 642 | 1 / 1 | 95 / 242 | 0 / 0 | 129 / 242 |
| drain-other | 589 / 657 | 1 / 1 | 188 / 257 | 0 / 0 | 188 / 257 |
| drain-stop | 499 / 645 | 1 / 1 | 99 / 245 | 0 / 0 | 172 / 245 |

All 1629 input packets were accepted and returned. The 45 silent
steps are reported separately. Across 25 trials all 90 consecutive
write pairs had a newer frame between verification and the next
submission. No stale or unauthorized write, false finish, or submission
after the cancellation recording started was found. Each cancellation
kept three lines. The judge rejected all 395 mutations of the desktop
traces. Those negative controls exercise the judge only. They do not
measure how often a person will change their mind mid-sentence.

## Stress test on short interruptions

The [additional ten trials](listen-drain.csv) used the same staged
actor, with the original backchannel and interruption WAVs instead of
the two revisions. These are separate from the 25 above. A valid
acknowledgment resumes speech and the task. A mute request must keep
the speaker silent and continue work. In both cases the judge requires
the correct four saved lines and an independently verified finish.

| Input | First try → strict | First packet | Sink onset | Write fence | Clip start to sink hold | Follow-up end to next verified save |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Assent | 2 → 2 / 5 | 895 / 1028 | 1115 / 1244 | 39 / 40 | 59 / 80 | 2136 / 2469 (2) |
| Mute and work | 1 → 1 / 5 | 956 / 973 | 1173 / 1185 | 40 / 40 | 40 / 60 | 1999 / 1999 (1) |

The fence starts at detected speech onset. Clip start includes leading
silence. All ten recordings overlapped output. The two successful
assents were indices 2 and 4. Only index 2 resumed in the original
audio epoch. Mute 1 was the only successful mute. The seven failures
had zero writes. Retain them even where all bytes were delivered.

* Assent 1 and mute 3 returned the same instruction echo about a
  frozen task. Agent-Venus converted both to cancel. Neither closed
  event used the optional flush. No explicit cancellation had been
  spoken. These are false cancellations, despite a clean write record.
* Assent 3 and 5 and mute 5 failed with a control-lane protocol error.
  The rejection records give counts but do not separate upstream
  invalid output from local exhaustion of the two-step limit. No
  control action was granted. These three exits failed media scoring.
* Mute 2 preserved the two user instructions. Venus proposed work
  alone without a playback quote. Mute 4 proposed mute but supplied
  no separate work evidence. Both were held until deadline. A hold
  prevents an unauthorized action but does not satisfy either task.

### Read-only follow-up

The [cancellation veto](cancel-audit.csv) at `a7dbbb6` now requires
a direct task cancellation in the closed Mandarin delegation. Other
cancellation proposals remain on hold. This guard can never authorize
a write. Replaying the previous [phase study](PHASE.md) blocks two
false cancellations with the same underlying label and retains all
40 cancellation slots. The rule was written after observing these
failures. It does not restore the lost speech or demonstrate that a
new desktop attempt would finish.

We then queried the same Agent-Venus service twice per distinct
archived Live label with this guard. First came the previous
change-first prompt and then a prompt explicitly separating work
from playback. The only tool was route. The probe did not see the
desktop, expected classes, speech or task indices. Hashes bind the
responses to their input order. Each task expands five recording indices
across two prompts and four alignments, including missing inputs.
These are 40 **slots** per class. Only 68 different labels reached
Venus in each pass. See [audit](drain-routes.csv).

| Probe | Closed / 68 | Valid route P50 / P95 | Assent | Mute | Pause | Cancel | Change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Change first](drain-change-first.csv) | 68 | 303 / 333 | 6 | 5 | 35 | 40 | 39 |
| [Separate](drain-separate.csv) | 59 | 304 / 417 | 3 | 7 | 35 | 40 | 6 |

Separate recovered both parts of mute 2, but nine unique requests
failed the single closed call check and 23 change slots were held.
Keep the original policy. Neither probe produced a wrong grant under
the existing work-only exception. A category match alone cannot verify
text or prove the user meant to continue. No probe outcomes count as
desktop successes.

## Resources and decision

One offline lab ran Live on one H100 and Venus on two. The measurements
before teardown were 29,681 MiB for Live and 78,599 MiB per Venus
device including caches. The monitor lifetimes account for approximately
1.04 aggregate GPU hours including warmup and the final routing probes.
No price was available. The lab released all three GPUs and both services. The only
planner connection was the local Venus Unix socket. The desktop phase
had 208 HTTP 200 responses and one 500. The probes added 136 HTTP 200
responses. There were no requests to M4, Bison, GLiDE, MiniCPM-o or
GUI-Owl. All 35 trials used unique task identifiers, with 2160/2160
real input packets returned. No stale submissions or effects and no
false finishes were observed.

Keep the bounded flush experimental. The matched edit trials justify
further work on the timing of a confirmed revision. They do not justify
using the current speech router as a general permission gate. Prioritize
a fresh, independently closed control for short inputs, log the reason
for each rejection, and test natural pauses and returning speech before
enabling the policy more broadly.

## Reproduce

Use the offline GPU setup in [Deployment](DEPLOYMENT.md) and the private
audio fixtures from [Indexed](LITERAL.md). Keep only the actor, package
lock, pinned fixtures and runtime dependencies in the disposable lab.
Keep the judge, transcripts and expected files outside the actor. The
first desktop preflight stopped because the staged directory lacked
`desktop.lock`. Restore the original lock and validate the complete
package set before starting. No scored recording was sent in that preflight.

Use the Web wrapper and C-X actor at `13d2c62`. Run `bash rows-run.sh`
with one block name at a time in the order below. The extra
`listen-drain` launcher and collector are from `3e37160` and use the
same actor. Start a new directory for each attempt. Export
`desk-report.py` results privately, check hashes across the transfer,
then concatenate the five reports per edit block in index order. For
the ten speech reports concatenate all backchannels then all interrupts.
Use `fl1-all-<arm>.log` for edits and `fl2-all-listen-drain.log` for speech.
Only sanitized projections are tracked.

```bash
set -eo pipefail
cd benchmarks/llada-live
private=../../.build/live
arms=(duet-warm-other duet-warm duet-drain duet-drain-other duet-drain-stop)
for arm in "${arms[@]}"; do
  node duet-score.cjs "$arm" "$private/fl1-all-$arm.log" | cmp - "$arm.csv"
  python3 -B duet-summary.py "$arm.csv"
done
node duet-audit.cjs "$private" "${arms[@]}"
node drain-latency.cjs "$private" | cmp - drain-latency.csv
node split-score.cjs listen-drain "$private/fl2-all-listen-drain.log" | cmp - listen-drain.csv
node cancel-audit.cjs "$private/phase-results.jsonl" "$private/phase-change.jsonl" | cmp - cancel-audit.csv
```

After all desktop jobs stop, generate the private input with
`node phase-audit.cjs "$private/phase-results.jsonl"`. The original
input must be reproduced from the pinned [phase sweep](PHASE.md).
Run the following in the disposable container, with the source files
for this read-only probe separate from the frozen actor.

```bash
for mode in change-first separate; do
  node phase-route.cjs "--$mode" < phase-goals.jsonl > "fl3-$mode.jsonl"
done
```

Bring the two private logs back to the offline judge and run

```bash
for mode in change-first separate; do
  node phase-audit.cjs "$private/phase-results.jsonl" "$private/fl3-$mode.jsonl" --change-first | cmp - "drain-$mode.csv"
done
node drain-route-audit.cjs "$private/phase-results.jsonl" "$private/fl3-change-first.jsonl" "$private/fl3-separate.jsonl" | cmp - drain-routes.csv
```
