# Pause, then resume from a saved document

The [previous study](BRIEF.md) interrupted the speaker before the first
editor action. Here, a verified save triggers the pause. The original
job was already issued. Replaying it could rewrite earlier work.

## Policy and isolation

The actor uses the [same pinned upstream sources](README.md) and
[isolated desktop](DRAIN.md). This is an adaptation of the Live Web
duplex API with Agent-Venus-35BA3B, not the untouched macOS example.
There is one 400 ms audio stream, a 20 ms software sink, a 10 Hz X11
camera and one Pi writer with bounded line-edit and finish permissions.
Speech and screenshots stay in the disposable lab. Only completed
delegations enter the task controller. Ground truth stays on the judge.

1. After a verified prefix, the second synthetic Mandarin recording
   asks to pause. Speech onset invalidates outstanding tool and model
   work. The device checks permission separately at paste and save.
2. A classified pause arms the next clip after 1200 ms. A fresh work
   grant needs a separate closed Live control and a Venus decision
   with a verbatim work quote covering the delegation. An acknowledgment
   does not reactivate a paused job. Cancel retains the saved prefix.
3. Await settlement of the previous Pi dispatch. Read the foreground
   editor, modification indicator and disk hash again. Require a
   newer frame. The scope check rejects replacement, skipping, early
   finish or a prefix that cannot be reconciled with an unambiguous
   ordered list in the original delegation. Only Venus can propose the
   next line and its exact contents. The local validator can veto a
   draft before Pi and checks the arguments again before the OS command.
   This mode cannot resume a free-form edit or a previously amended job.
4. The offline judge checks the three audio hashes, timing and sequence,
   two closed controls, pause fence, superseded revisions, every intermediate
   file prefix, Pi receipts and final bytes. A cancellation also requires
   no later grant, tool call or save. No synthetic completion speech is
   inserted. The software speaker stays muted on a work-only grant.

We ran the following blocks in order. The second and third recordings
are shared across indices, with a different third recording for
cancellation. Each block uses five independent fresh X11 desktops.
The opening varies by index. No recording is retried. All latency
figures below are nearest-rank P50 / P95 in milliseconds. At n=5, P95
is the maximum. Do not treat the repeated control recordings as a
sample of five speakers or phrasings.

* [Serial](saved-serial.csv) waits for routing before the new disk
  check, observation and next visual decision. This first block
  includes service cold starts.
* [Parallel](saved-parallel.csv) uses the same recordings. For a plausible
  continuation it takes a provisional observation, sends one read-only
  planning request and routes the interruption using the same model.
  Before any dispatch, routing must succeed, the prefix must still
  match and a new image must be acquired. Reuse requires an exact match
  of the entire model request including the image. Otherwise, discard
  the draft and ask from the current frame.
* [Late](saved-late.csv) changes to the other five opening recordings
  and pauses after three verified lines. The policy is Parallel.
* [Stop](saved-stop.csv) uses the Serial openings and Parallel policy.
  The final recording requests cancellation instead of continuation.
* [Route first](saved-lead.csv) uses the Serial recordings and starts
  the read-only control decision before the provisional observation.
  The same grant, recheck and exact-match rules apply.

## Results

First means no read-only planner retry. All parallel conditions may
discard an unused draft and query a fresh image. We count discarded
drafts separately from retries. Block is measured from detected pause
speech to the local fence. Sink hold starts at the beginning of the
pause recording and includes its leading silence. The last three
timings start at the end of the last recording. Issue is the next Pi
submission. Save requires an independent disk readback. End requires a
verified finish or the cancel fence, as applicable.

| Block | First → strict | Block | Sink hold | Issue | Save | End |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Serial | 4 → 5 / 5 | 40 / 41 | 61 / 62 | 1319 / 2285 | 1487 / 2455 | 3049 / 4040 |
| Parallel | 5 → 5 / 5 | 40 / 41 | 60 / 62 | 1621 / 1631 | 1789 / 1803 | 3291 / 3402 |
| Late | 5 → 5 / 5 | 40 / 40 | 60 / 60 (4) | 1483 / 1791 | 1656 / 1962 | 1959 / 2415 |
| Stop | 5 → 5 / 5 | 40 / 41 | 61 / 62 | — | — | 1359 / 1369 |
| Route first | 3 → 5 / 5 | 40 / 41 | 61 / 62 | 1431 / 1523 | 1601 / 1692 | 3080 / 3158 |

All pauses were recognized. All 20 continuation trials appended only
the missing suffix. The five cancellations retained exactly the first
line. In Late trial 1 the speaker was idle when the user paused, so
it provides no stop timing. The other 24 trials actually interrupted
software playout. None measured a physical microphone or speaker.

The opening takes about ten seconds. First audio here means a first
packet, and first save means the first readback after a file change.
The CSV also includes first packet, first sink and first save from
detected opening speech onset.

| Block | Opening end → first audio | Opening end → first save | Pause clip end → classified pause | Final clip end → routing start | Routing interval |
| --- | ---: | ---: | ---: | ---: | ---: |
| Serial | 980 / 1040 | 3435 / 5302 | 1306 / 2073 | 609 / 699 | 325 / 983 |
| Parallel | 899 / 1024 | 3322 / 3481 | 1298 / 1311 | 607 / 609 | 576 / 591 |
| Late | 957 / 979 | 3374 / 4073 | 923 / 1008 | 756 / 766 | 589 / 611 |
| Stop | 899 / 1025 | 3320 / 3615 | 1291 / 1306 | 1048 / 1055 | 304 / 320 |
| Route first | 898 / 1026 | 3327 / 3459 | 1314 / 1317 | 609 / 610 | 464 / 470 |

## Interpretation

Use Serial as the conservative reference for this editor. Leave
speculation opt-in. Starting planning first **increased** median
within-pair time to save by 260 ms. In the matched indices 2–5,
excluding the first cold pair, Parallel was slower by 104, 325,
260 and 302 ms. The median within-pair saving with Route first was
only 7 ms across all five. Its per-index savings were 763, 7, −209,
−152 and 186 ms. These paired differences and the differences of the
two medians are distinct statistics. Blocks were sequential rather than
randomized, and only Serial included the first cold inference.
The apparent reduction in maximum latency is inconclusive.

* Parallel had five request mismatches. The original telemetry does
  not distinguish changed pixels from other differences. In Late,
  four drafts matched and were used, with one mismatch. Late used
  different prompts and saved prefixes and has only one line left.
  It cannot serve as a speed comparison against Serial.
* Route first logged a changed image on both mismatches. Three drafts
  matched, but two returned HTTP 500. Only index 5 reused a successful
  prediction. On all mismatches the actor queried a fresh prediction.
  It never relaxed the exact-image gate.
* The service log contains three multimodal cache misses and three
  HTTP 500 responses. The read-only retry was exercised in Serial 2
  and Route first 2 and 4. Each took a newer image and asked the
  same planner once. No accepted action was resent. These failures
  merit a separate cache experiment. This test does not establish
  the cause of the cache misses.

The 25 distinct tasks had 105 unique Pi submissions, 85 verified
line saves, 20 verified finishes and 25 abandoned old plans. No stale
submission, stale readback, stale effect, unauthorized submission or
false finish was recorded. All 1533 input chunks were accepted and
returned. The offline judge rejected 445 altered traces. Change of
focus, changed file hash and a dirty editor were fault-injected on
a simulated device only. We have not tested a human racing a real
keystroke. The actor submits one logical line at a time but the
Mousepad backend pastes the resulting whole document and saves it.
There is a residual race between authorization and the OS command.

This does not address the [short assent and mute failures](BRIEF.md).
The current recovery path requires a recognizable pause, a separately
recognized explicit continuation and an ordered prefix. No separate
user-facing spoken completion was assessed here.

## Reproduction and cost

Follow [deployment](DEPLOYMENT.md) and [fixture setup](BRIEF.md).
Use a new private workspace, the same pinned runtime and a single
isolated service lifetime. With the actor and launcher at `1b6fe97`,
run `bash rows-run.sh` once per block in order: saved-serial,
saved-parallel, saved-late and saved-stop. Use a separate project
copy at `e6a0172` for saved-lead on the same services. This adds
the priority experiment and the pixel mismatch bit. The first four
blocks have no such bit. Keep the audio schedule in the stimulus
source, not in model inputs. For each block use `desk-report.py`
on each private directory and verify the transferred hashes. Keep
the five JSON records in index order in ps1-all-<block>.log. The
offline judge is the only component with the expected file contents.

```bash
cd benchmarks/llada-live
set -eo pipefail
d=../../.build/live
arms=(saved-serial saved-parallel saved-late saved-stop saved-lead)
for arm in "${arms[@]}"; do
  node prefix-score.cjs "$arm" "$d/ps1-all-$arm.log" | cmp - "$arm.csv"
done
node prefix-audit.cjs "$d" "${arms[@]}"
python3 -B prefix-summary.py "${arms[@]/%/.csv}"
```

The offline lab used two H100s for Venus and one for Live. Before
shutdown they showed 78,673 MiB per Venus device and 29,683 MiB
for Live including caches. The monitors accounted for approximately
0.78 aggregate GPU hours including startup. No price was available.
Both containers had no IPv4 routes. The only planner used the private
Unix socket, with 163 HTTP 200 and three HTTP 500 responses.
No M4, Bison, GLiDE, GUI-Owl or MiniCPM-o requests were observed.
Both services were stopped and all three GPUs were released.
