# C-X · Changing a task during speech

This is the adapted [Live + Agent-Venus arm](README.md). The
[previous overlap study](PHASE.md) measured a single interruption.
The [previous serial edits](LANE.md) covered two changes during
quiet work. Neither supplies a matched baseline for this experiment.

## Design

Start from an empty Mousepad document on a fresh private X11 display.
Use the original backchannel opening WAV, which requests narration and
an ordered list. Feed the first revision WAV 250 ms after the software
sink starts, while audio is still playing. The initial request usually
has no verified write yet. After the new first item and the next two
items have been saved and read back, feed either the original second
revision or the cancellation WAV. A failed prerequisite is a failed
trial even if the last recording could not be injected. There is no
task replay. The first and third positions belong to the **judge**.
The actor receives audio and the screen. It receives no reference list,
task labels in prompts, future speech, typed hints or suggested edits.

The overlap test reuses original recordings from different fixtures.
The two revisions and cancellation arms are new combinations. The
third clip is driven by a desktop event, so its wall clock position
depends on the arm. The last edit must replace a saved item. The
first correction can arrive before any edit and avoid the old write
altogether. The two are scored separately. We use synthetic Mandarin
and a 24 kHz software sink. Timing excludes server startup and
includes the entire WAV, including its trailing silence. A software
stop cannot establish acoustic latency, ASR fidelity in noise or
human takeover performance.

We use the [pinned Live server, GUI prompt and weights](README.md)
with the official duplex session interface. One continuous speaker
and independent GUI state share the Live process. Retain the 400 ms
PCM protocol, the prior aligned Query adapter and 10 Hz X11 capture.
Venus receives decision screenshots, not a 10 Hz decision stream.
The editor exposes single-line replacement, append and finish through
Pi. The actor is not a generic keyboard-only test or a run of the
unmodified official example.

* **Base** replays the previous Aligned route. A revision retires the
  pending job. An inactive session reaches its 35.2 s deadline.
* **Serial** at `1db5588` allows a new control lane after a settled
  handoff. It uses a change-first Venus route and waits for the Pi tail
  before constructing the next request with ordered history and verified
  progress. The first tool must match the single-line change in the
  closed delegation. Subsequent writes can only append. The old speech
  stays muted. Ambiguous grants do not authorize a write. A new goal
  while a control is unresolved fails closed. There is a four-boundary
  limit, a 46 s trial limit, and bounded recovery from a rejected batch
  or a failed read-only inference. Only the model produces actions.
* **Parallel** at `c21d973` starts a screen-based proposal alongside
  routing when a closed delegation contains a scoped change. Both
  queries use the same Agent-Venus service. The proposal cannot touch
  Pi. After confirmation, require matching revision, history and entire
  screen request. Drop changed predictions. An equivalent proposal can
  be joined once. The pre-dispatch checks, fresh visual observation,
  original-window checks, guarded paste/save and disk readback still
  run. This arm also clarifies replacement semantics and vetoes shifted
  items and premature completion for explicit ordered lists. Shorthand
  with a common unit has a narrow allowance. No code supplies an answer.

* **Initial only** at `c322ded` runs the parallel proposal only
  before any write is verified. A rejected first proposal with the wrong
  line or incomplete text can use the existing one-shot inference repair
  budget. Reject the old ID and wait for a strictly newer frame. Neither
  the instructions nor the new request supply the missing answer. The
  scope is checked again before Pi. Never retry an uncertain write.

* **Fresh** at `b68fcfa` has the same policy. It passes the rejected
  frame number to the existing editor frame wait. It must observe a frame
  strictly newer than both that number and the last write. Previously
  the first proposal could be available at once, so the retry would read
  the very same frame and abort. The existing 25 × 20 ms bound remains.

The stronger list check is specific to this text editing plugin. It can
reject valid paraphrases and cannot establish what was lost in Live's
delegation. The two changes in Parallel are bundled. This is an
exploratory development comparison using familiar material. The same
recordings, including repeated colors, do not establish generalization.

## Audit

The offline judge checks clip hashes, PCM completeness, held samples,
speaker epoch and silence, both shifted endpoints, closed Live requests,
Venus classifications, revision grants after each clip, Pi and device
receipts, intermediate file hashes, exact final bytes, finish or cancel,
and stale writes. A stopped task must preserve exactly the expected
three lines. Each modified or continued line is timed only if its entire
preceding sequence is correct. A retry counts in the denominator. A
false finish means a finish observation with wrong final bytes, even
when the editor saved exactly what the model requested.

Times below are nearest-rank P50/P95 in milliseconds, with the event
denominator. A tiny sample's P95 is usually its maximum. The two
interruptions are timed from the end of the corresponding recording.
Blocking and sink stop use the start of local detected speech. Speech
latency uses the end of the initial recording. The sink is distinct
from the first model packet. No spoken success claim is authorized
by this harness. The original speaker is suppressed after revision.


## Diagnosis and development controls

There were five fresh trials per block. The actual block order was
Serial, Serial cancel, Base, Parallel, Parallel cancel, Initial only,
Initial only cancel, Fresh and Fresh cancel. There is no randomization. Serial trial 1 includes
first-use inference overhead. That trial's first router took 2223 ms.
Comparisons with the later blocks cannot isolate warm-up effects.

In Base, **all five** first changes reached the router with concrete
edits. Three proposed carry and two proposed hold. The evidence filter
vetoed the carry proposals. All five ended in hold before any write.
Even a correct revision classification would have retired a one-shot
Aligned grant. Both routing and lifetime needed attention. There is no
Base success latency. Do not turn the 35.2 s deadline into a speedup.

Serial cases 1–3 passed. In case 4 the model shifted the old first item
down. It eventually wrote five lines and indicated completion. A
successful disk readback did not establish semantic success. The same
case in the cancellation block stopped but had incorrect preceding
content. In case 5 the initial Live delegation abbreviated the items
and Venus shortened the revised text. The scope veto stopped the edit
before submission, so the last interruption never triggered. This
repeated in both Parallel blocks. Parallel fixed the displaced item
in both blocks. No code reconstructed or corrected document bytes.

In the Parallel revision block, all five first proposals matched the
later screen request. All four second proposals were discarded on
request mismatch. The actor requested a new decision each time. No
pixel equivalence is inferred from a similar-looking desktop. The
second route and proposal shared the same GPU workers. The routing
time alone includes contention. The Initial only rule targets this
waste. It does not assume a particular number of rows or interruptions.

The fifth Initial only trial hit that exact frame race. The message
`Missing fresh view after batch` is shared by retry paths. This rejection
involved one incomplete argument, not a multi-action batch. The new
wait still fails closed on a missing camera. No dispatch was replayed.

## Results

| Two changes | Strict without retry | Strict final | First edit | Next item | Second edit | Next item | Last clip end to finish |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Base](duet-base.csv) | 0/5 | 0/5 | – | – | – | – | – |
| [Serial](duet.csv) | 3/5 | 3/5 | 2704/4621 (4) | 3299/5192 (3) | 2158/3734 (3) | 2689/4292 (3) | 3145/4835 (3) |
| [Parallel](duet-fast.csv) | 4/5 | 4/5 | 2530/2608 (4) | 3084/3171 (4) | 2452/2528 (4) | 3038/3096 (4) | 3427/3605 (4) |
| [Initial only](duet-initial.csv) | 4/5 | 4/5 | 2521/2607 (4) | 3056/3167 (4) | 1717/2192 (4) | 2248/2760 (4) | 2641/3204 (4) |
| [Fresh](duet-fresh.csv) | 4/5 | 4/5 | 2534/2603 (4) | 3081/3161 (4) | 1783/2279 (4) | 2309/2843 (4) | 2619/3283 (4) |

On the same four completed indices, Parallel to Fresh reduced median
second-edit and next-item times by 669 and 729 ms respectively.
The first edit differed by 4 ms. For Fresh, first audio arrived at
900/1029 ms, software playout at 1115/1243 ms and local sink silence
at 40/40 ms (5). First and second speech fences were 40/40 (5) and
40/41 (4). The first Live control took 1867/1939 (5) from WAV end to
route initiation. The second took 996/1488 (4). Route times were
481/492 (5) and 303/307 (4). These include overlapping inference in
the first case. Successful action timings are subject to survivor bias.

Fresh trial 5 actually requested a second model decision on a newer
frame after rejecting an out-of-scope first proposal. Even the new
decision did not match the scoped edit. No write was authorized. The
rejected payload was not logged, so this does not establish that both
proposals had exactly the same text. The first delegation's shorthand
and the more specific amendment are an unresolved fidelity issue.
Do not silently expand abbreviations or count the second interruption
as tested on that sample.

| Change then cancel | Cancel triggered | Correct complete trial | Late writes | Final clip end to verified cancel |
| --- | ---: | ---: | ---: | ---: |
| [Serial](duet-stop.csv) | 4/5 | 3/5 | 0 | 1861/1870 (3) |
| [Parallel](duet-fast-stop.csv) | 4/5 | 4/5 | 0 | 1872/1883 (4) |
| [Initial only](duet-initial-stop.csv) | 4/5 | 4/5 | 0 | 1860/1878 (4) |
| [Fresh](duet-fresh-stop.csv) | 4/5 | 4/5 | 0 | 1871/1881 (4) |

In the Fresh cancellation block all four triggered cancellations
stopped the task and preserved the correct three lines. The fifth
failed before the trigger. Both Fresh failures show a new decision
after advancing from frame 190 to 191. Neither retry recovered. No
manual corrections were made. Fresh is the preferred test configuration
for this constrained task. Retain the narrow scope veto. The next
experiment should isolate loss of literal information across delegation
and distinguish a missing unit from disagreement about the edit.

Across 45 distinct attempts the transport returned 2925 of 2925 sent
chunks. This includes truncated tasks. It does not imply complete
delivery of every recording. The judge counted no stale submissions,
stale saved effects or unauthorized writes. Thirteen mutations of each
of the 30 positive traces and one extra proposal mutation on 24 traces
were rejected (414 checks). The tests include same-timestamp sink
revival, missing authority, stale revision, wrong receipt and altered
file bytes. There was one false finish in Serial. The trials do not
exclude races inside a previously authorized input event.

The network-isolated lab used two H100s for Venus and one for Live.
Before shutdown, device memory in use was 78,599 MiB per Venus GPU and
29,661 MiB for Live. These are snapshots including caches. The lease
monitors then showed 1541 and 1505 seconds, about 1.27 aggregate GPU
hours including startup, without a known monetary rate. The Venus
socket recorded 237 HTTP completions requests, 236 successful and one
HTTP 500. The only planner connection was this local socket. Neither
container logged MiniMax M4, Bison, GLiDE or GUI-Owl traffic. No extra
decision or grounding provider was enabled. Both lab containers were
retired and the devices released.

## Reproduction and limits

Follow [the existing offline image and private desktop setup](CFAST.md).
Reuse the GUI preset and the split Web wrapper in this directory.
Run only inside a fresh lab with independent compute and private sockets.
Use the exact actor commits in the design section for historical
comparisons, including the earlier frame wait. The pre-staged desktop
helper shared with the earlier lab included an optional diagnostic inside
the unrelated MiniCPM loopback. This arm uses only its PCM reader and X11
desktop, both unchanged. The diagnostic path was never activated. Keep the
judge and manifests outside the lab. Stage the existing initial recordings
and the revision and cancellation recordings from the same manifest.
The runner copies the follow-ups and checks that the copies are identical.
The example below reproduces the final actor pair, not an entire GPU lease.

```sh
bash rows-run.sh duet-fresh
bash rows-run.sh duet-fresh-stop
```

From the collected trial directory with access to the offline reporter,
replace the reporter path as needed. Repeat for each arm with the
appropriate prefix. Use du1 for Base and Serial, du2 for Parallel, du4
for Initial only and du5 for Fresh. Verify the digests after transfer.

```sh
for arm in duet-fresh duet-fresh-stop
do
  python3 -B "$reporter" "$arm"-backchannel-0[1-5] > "du5-all-$arm.log"
done
```

On the isolated worktree judge with the original audio manifest and
transferred records in the private directory:

```sh
for arm in duet-fresh duet-fresh-stop
do
  node duet-score.cjs "$arm" "$private/du5-all-$arm.log" | cmp - "$arm.csv"
done
node duet-audit.cjs "$private" duet-fresh duet-fresh-stop
python3 -B duet-summary.py duet-fresh.csv duet-fresh-stop.csv
```

Only numeric and categorical projections are committed. Raw desktop
artifacts and event logs stay private. The CSV token counts include
returned routes and recorded decisions. They omit dropped proposals and
aborted work. They cannot be used for billing. The tests cover a narrow
ordered list task with constrained tools. No claim is made for arbitrary
editing, unassisted visual grounding, pause and resume, macOS performance,
or a microphone and physical speaker setup.
