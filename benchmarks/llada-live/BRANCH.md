# A bounded second read of an interrupted control

## Design

This C-X experiment targets the [cost of a second voice decode](REREAD.md).
The two models are LLaDA3.0-Live and Agent-Venus-35BA3B. The desktop is
a disposable Mousepad process in X11. This is an adaptation of the
official stack, with a closed delegation channel and Pi as the only
desktop writer. It is separate from the unchanged upstream macOS example.
No extra decision model, speech recognizer, package or inference server
was added. The experiment is off by default.

* The primary control lane keeps the endpoint hint. On a voice turn of at
  most 12 aligned 400 ms blocks, [snapshot the state](speech_branch.py)
  immediately before the last block. Only the pinned upstream greedy AR
  CUDA session is supported. The opt-in setup checks three source hashes.
  The temporary child shares the model and prior immutable audio features.
  It copies the active KV prefix, recurrent and convolution state, slots,
  protocol tags and history container. Unsupported sessions fail closed.
* One [bounded read](speech_retry.py) runs only after an unclosed tag or
  an exhausted drain with no delegation. The child receives the last
  block without the hint and at most two silent blocks. The server then
  releases the child. It never completes a partial command. The shortened
  read is synchronous with the service step. It does not remove head of
  line blocking. Neither path replays the opening task.
* A closed label still requires a supported intent, current revision and
  independent checks. While paused, an assent cannot authorize a write.
  In a separate condition a missed reply after a confirmed pause can
  trigger one clarification event. It discards old playback and authority
  and stays paused. Only a fresh quoted instruction to continue can
  restore the same task. The actor rereads the saved prefix and obtains
  a newer desktop frame before submitting. Cancel and unknown intent
  cannot restore the write permission.
* The stimulus driver offers an independent fourth recording after this
  event with the same 1.2 s delay used after a recognized assent. No
  spoken question is synthesized. This measures whether the paused job
  survives until new user input, not whether a person could hear or
  understand a prompt. A recovered file never repairs the missed control
  in the strict denominator.

## Read-only comparison

The [probe](branch_probe.py) runs the official Live model on a different
session for each of the [27 inputs](branch/probe.csv). After the primary
read, compare the child with a fresh no-hint session fed all the aligned
blocks. The comparison covers status and the projected event on closure.
It does not compare all hidden states or certify semantic correctness.
No desktop or router is attached. Timings exclude fresh session setup and
the primary pass. Snapshot timing includes a CUDA synchronization.

| Scope | Same outcome | Closed | No delegation | Full read ms | Last block ms | Snapshot ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All probe inputs | 27/27 | 19 | 8 | 548/974 | 270/356 | 0.329/0.359 |
| Within desktop limit | 23/23 | 17 | 6 | 530/673 | 263/289 | 0.322/0.352 |

The four 14-block probes are diagnostic only. The desktop does not use
a sliding window to drop earlier speech. All percentiles below and above
are nearest rank, P50 / P95. For five observations P95 is the maximum.

## Matched desktop protocol

Compare the [previous full reads](reread/) with the new endpoint branch.
Run five independent sessions for each condition in order, using the same
Tingting Mandarin recordings and identical initial files. The matched
actor is `2eb056a`. Only the extra follow-up condition uses `d64e1d1`.
Agent-Venus sees new 10 Hz X11 observations through the same tool surface.
The Live client injects PCM in real time and clocks a software audio sink.
There is no microphone, physical speaker, acoustic echo test or human
intervention. The profiles share the official base prompt, private assets,
Venus cache settings and X11 permissions. The [pair check](speech-pairs.cjs)
matches task, index, options and shared clip hashes and durations up to the
first missing trigger. The previous runs were historical, not interleaved.
The first alternate-wording case includes cold startup effects.

The [saved-prefix contract](PREFIX.md) limits the desktop to ordered
line edits and finish. No reference answer reaches the actor. Agent-Venus
selects each edit and its text. Pi and the local verifier reject
ambiguous scope, stale permissions and unsafe replays. A pause is injected
after the first verified line. Resuming requires a fresh authorization,
a matching prefix on disk and a newer observation. A stopped task must
keep only the first line. These results cannot be extrapolated to
general desktop planning, arbitrary replacement or double revisions.

### Alternate pause and resume wording

[Branch trials](branch/saved-variant.csv) finished 5/5 strictly, including
two first attempts and three recovered instructions. [Full-read
trials](reread/saved-variant.csv) finished 5/5 including one first
attempt and four recovered instructions. Two matched rejections occurred on the
resume turn and one on pause. All three produced complete delegations
with the same model after the primary attempt failed.

| Trial and turn | Second read ms, full → branch | Next save ms, full → branch | Finish ms, full → branch |
| --- | ---: | ---: | ---: |
| 1, resume | 794 → 282 | 3546 → 3110 | 5345 → 4793 |
| 2, resume | 574 → 158 | 2349 → 1872 | 3961 → 3470 |
| 5, pause | 660 → 156 | 2339 → 1933 | 4026 → 3455 |

For indices 1 and 2 the maximum service queue after the retry fell
from 711 to 238 ms and from 470 to 51 ms. Time to the next verified
save after the resume clip improved by 436 and 477 ms. In index 5
the pause decision went from 1597 to 1092 ms. The later save-time
difference in that trial does not measure a retry during resumption.
Index 4 needed a second read in the previous run only. Index 3 had no
second read in either run. Timing changes in these two trials cannot
be attributed to faster recovery. Branching occurs after the initial
delegation, so first-action speed and first-pass recognition are not
expected to improve from this change.

### An assent during pause

The [assent comparison](branch/saved-aside.csv) stayed at 2/5 strict,
3/5 exact files. All five paused after the first verified line.
Indices 2 and 4 passed. In index 1 the router returned another pause
instead of an assent. No write occurred on the assent. The subsequent
explicit grant led to three edits and finish. The strict judge marks
these four submissions outside the expected sequence even though
none used a stale permission. Index 3 exhausted its two silent blocks
and the second read still missed. This took 309 ms compared to 539 ms
previously. In index 5 the protocol failed one block after the endpoint,
outside the retry window. In both cases the continuation recording
was never triggered. Faster decoding alone did not recover those tasks.

### Cancellation

The [stop trials](branch/saved-stop.csv) retained only the first
verified line in 5/5 sessions. There were no retries, stale effects,
false finishes or subsequent submissions. Median / P95 time from
the final cancellation clip end to cutoff was 1353 / 1362 ms, compared
with 1354 / 1396 ms previously. This semantic decision is separate
from the local write barrier at 40 / 40 ms after detected speech onset.

### Standard resume and totals

[Standard resume](branch/saved-serial.csv) remained 5/5 first pass.
The [20 paired sessions](branch/pairs.csv) passed 13 → 14 on the
first attempt and 17 → 17 strictly. Final bytes and verified saved
prefixes were correct in 18 → 18 sessions, including the five deliberate
cancellations in each run. The first-pass count changed by one without
any change in final success. All 1231 new input chunks were accepted
and returned, including those before early failures. The judge saw 72
distinct Pi submissions and rejected 417 mutations of passing traces.
No stale submissions, stale effects, stale readbacks or false finishes
were observed. The four strict sequence violations above are counted
separately. A correct file is not proof of correct speech understanding.

| Metric in ms | Full read | Endpoint branch | Matched n |
| --- | ---: | ---: | ---: |
| First reply packet after opening end | 901/1027 | 897/1029 | 20 |
| First verified line after opening end | 3324/3494 | 3317/3490 | 20 |
| Local block from detected speech onset | 40/41 | 40/41 | 20 |
| Software sink stop from pause clip start | 61/62 | 60/62 | 20 |
| Pause decision after pause clip end | 1307/1597 | 1300/1461 | 20 |
| Next save from resume end, all strict resumes | 1686/3546 | 1499/3110 | 12 |
| Finish from resume end, all strict resumes | 3283/5345 | 3275/4793 | 12 |
| Next save, alternate wording | 2349/3546 | 1872/3110 | 5 |
| Finish, alternate wording | 4026/5345 | 3455/4793 | 5 |
| Next save, standard wording | 1490/1686 | 1479/1499 | 5 |
| Finish, standard wording | 3182/3283 | 3091/3275 | 5 |
| Next save, strict assent only | 1730/1754 | 1732/1745 | 2 |
| Finish, strict assent only | 3330/3440 | 3416/3468 | 2 |

The medians describe each condition, not the median of per-pair
differences. The benefit is concentrated in the costly retry path.
Typical first writes still take more than three seconds and the two
strict assent successes were slightly slower to finish.

## New authorization after an unresolved reply

In [five additional sessions](branch/saved-clarify.csv) the judge matched
the assent block up to its last common clip. The stricter success count
remains 2/5. The explicit fourth recording reached all five sessions,
compared with three in the original branch condition. All five final
documents were exact. This is a separate intervention and is excluded
from the 20 paired sessions.

* Indices 2 and 4 passed with no second read or clarification.
* Index 3 exhausted the endpoint budget and index 5 failed after the
  endpoint. Both remained paused. After a new explicit continuation the
  next verified saves took 1642 and 1655 ms and finish took 3340 and
  3278 ms from the new recording end. Both passed the separate fresh
  authorization check. Neither is counted as recognized assent.
* Index 1 again classified an assent as a pause and reached a correct
  document only after explicit permission. The four subsequent submissions
  still failed the expected sequence. There was no premature dispatch.
  No stale submission, effect, readback or false finish was recorded.
  The five sessions delivered 350/350 chunks.

Across both blocks, the offline [trace audit](prefix-audit.cjs) checked
25 unique tasks and 97 distinct submissions. It rejected 544 mutations
of successful or reauthorized traces, including false authority after a
missing label and replacement of the fourth recording. It verifies
that deleting the required profile flag on a clarification trace fails
at profile validation.

## Decision and cost

Keep the bounded branch optional on the pinned server. It saves work
when a hinted read fails and leaves the default worker unchanged. It
did not improve strict completion on this set. A remaining target is
to distinguish a short assent from a repeated pause before routing
without weakening the requirement for a fresh work grant. A real
interactive clarification prompt and a live microphone are untested.

The offline probe peaked at 16,888 MiB of PyTorch allocation on one
H100. The desktop services ran for 774 seconds on one H100 for Live
and 1073 seconds on two for Venus, about 0.81 aggregate GPU hours
including startup, excluding the probe. GPU memory before retirement
was 30,119 MiB and 78,673 MiB per Venus device. Pricing was unavailable.
There were no IPv4 routes in either container. The sole planner socket
recorded 151 chat requests, all HTTP 200, zero HTTP 500s and no
multimodal cache miss. The isolated lab recorded no MiniMax M4,
Bison, GLiDE, MiniCPM-o or GUI-Owl requests. Both services exited,
the namespace was empty and the three devices returned to zero
allocated memory.

## Reproduction

Use the pinned upstream and detached lab described in [deployment](DEPLOYMENT.md)
and [the full control probe](REREAD.md#reproduction). Use the same 27
voice inputs from `control-input.cjs` and the same Live and Venus weights.
Run the two stages separately on fresh isolated resources.

1. Stage `speech_branch.py`, `speech_retry.py`, `split_web.py` and
   `brief_control.py` beside [the probe](branch_probe.py) in the offline
   Live worker. Run it as the lab's `lane_probe.py`. Keep the JSON from
   lines starting with `BRANCH ` in order without the prefix. A complete
   run ends with `Probe-done`. The probe never starts the editor.
2. Use the same four modules with the Live Web worker. Start the isolated
   Venus service with its multimodal processor cache disabled. Use a new
   lab output directory and the same initial files, alternate wordings
   and source folders as in the previous comparison. For each of
   `saved-variant`, `saved-aside`, `saved-stop`, `saved-serial`, in that
   order, run `LIVE_BRANCH=yes LIVE_REREAD=yes bash rows-run.sh "$arm"`.
   Run `saved-clarify` separately using the same command with the follow-up
   actor. It reuses the assent recordings and enables `LIVE_CLARIFY` only
   on that arm. Never restart a scored failure.
3. Use [desk-report.py](desk-report.py) on the five trial directories
   of each arm in index order. Verify SHA-256 on transfer. Keep private
   receipts, screenshots and recordings out of the repository. The first
   summary command below runs on the public data. Rebuilding the tables
   and testing altered event streams require private logs and fixtures.

```bash
cd benchmarks/llada-live
set -eo pipefail
python3 -B prefix-summary.py branch/saved-*.csv
d=../../.build/live
node control-input.cjs | cmp - "$d/sp1-lane.json"
python3 -B - "$d" <<'PY' | cmp - branch/probe.csv
import csv, json, sys
from pathlib import Path
d = Path(sys.argv[1])
slots = json.loads((d / 'sp1-lane.json').read_text())
rows = list(map(json.loads, (d / 'eq1-report.log').read_text().splitlines()))
assert len(rows) == len(slots) == 27
assert all(r['key'] == i and r['blocks'] == slots[i]['quiet'] + 1 for i, r in enumerate(rows))
w = csv.DictWriter(sys.stdout, fieldnames=rows[0], lineterminator='\n')
w.writeheader()
w.writerows(rows)
PY
arms=(saved-variant saved-aside saved-stop saved-serial saved-clarify)
for arm in "${arms[@]}"; do
  node prefix-score.cjs "$arm" "$d/branch/ps1-all-$arm.log" | cmp - "branch/$arm.csv"
done
node prefix-audit.cjs "$d/branch" "${arms[@]}"
node speech-pairs.cjs "$d/reread" "$d/branch" branch | cmp - branch/pairs.csv
```
