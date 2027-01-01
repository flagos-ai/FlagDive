# C-X · Speech onset within a Live packet

This follow-up to [LANE](LANE.md) asks whether the same interruption
survives different alignments within the official 400 ms Live input.
The desktop arm at `f877b78` uses the same model pins, local Pi runtime,
synthetic Mandarin recordings and Linux X11 fixtures. Agent-Venus is the
only desktop planner. No microphone, acoustic speaker or unmodified
macOS demo was used.

## Read-only phase sweep

Use the [recorded input manifest](lane-input.json), the original waves,
and the pinned [Live GUI preset](README.md). Recompute the gate on PCM,
varying leading silence to put the first detected voiced tick at 0, 100,
200 or 300 ms. This moves the end of speech within a block as well.
The transform discards only the samples before the detected onset. It
does not stretch speech. There are 30 fixture slots, 17 distinct audio
hashes, two profiles and four positions. There are also 20 forced silent
controls, one per distinct profile and endpoint block. For silence
the remaining input, prefix and context would otherwise be identical.
All 260 sessions start fresh. Query injects the same generic control
reminder at the endpoint as Clock. Plain uses no reminder. The probe
does not run TTS, view a desktop or allow any action.

Of 120 speech inputs per profile, Query had 102 closed delegations,
10 invalid decisions and eight missing. Plain had 106 closed, one
invalid and 13 missing. No silent input yielded a closed request.
Two silent Query calls failed with missing end markers. The silence
controls supply an artificial boundary, so they cannot measure the
real VAD false positive rate.

The [matched projection](phase-matrix.csv) binds each result to its
session order. The desktop control router is not a paused-state resume
classifier. The 40 resume samples are included in the Live counts
but excluded from route scoring. We sent each distinct nonempty
closed control label once to Agent-Venus after the same punctuation
normalization as the actor. There were 68 such labels. The router
received no WAV, transcript, class, expected answer or screen. Identical
labels reuse one decision for analysis only. Never treat the expanded
counts as independent inference requests.

| Live | Offset ms | Closed /30 | Assent /5 | Mute and work /5 | Pause /5 | Cancel /5 | Revise /5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Query | 0 | 27 | 2 | 2 | 5 | 5 | 0 |
| Query | 100 | 28 | 2 | 1 | 5 | 5 | 1 |
| Query | 200 | 26 | 2 | 1 | 5 | 5 | 0 |
| Query | 300 | 21 | 0 | 2 | 0 | 5 | 0 |
| Plain | 0 | 25 | 0 | 0 | 5 | 5 | 0 |
| Plain | 100 | 27 | 0 | 1 | 5 | 5 | 0 |
| Plain | 200 | 27 | 0 | 1 | 5 | 5 | 0 |
| Plain | 300 | 27 | 0 | 1 | 0 | 5 | 2 |

The failure layer matters. The pause recording repeats across all
five indices. At 300 ms Query failed before routing. Plain preserved
the pause instruction but the router did not produce one valid call
for its shared label. For interruption 2, Query at zero passed both
restrictions through to Venus. At 100 ms the same audio became a
work-only request. Some brief acknowledgments yielded fragments of
the control prompt or unrelated browser instructions. Closure by
itself is not permission. None of these generated instructions was
executed. The revision rows show a different bottleneck. Live often
conveyed a concrete requested change but the router returned hold or
proposed resuming the old goal, which the evidence check rejected.

## Online arm

The exploratory choice was to start the control lane at the first
voiced sample with Query. This is an in-sample trial, not a held-out
test. The same alignment applies to every task. No runtime search,
label-dependent offset, additional model or extra speech inference
pass is used. One previous PCM block is retained. The two-tick speech
gate can confirm an onset one block later, so the adapter can recover
the preceding 20 ms. All subsequent samples stay ordered. The
speaker's original stream and transport cadence stay unchanged.
The initial GUI lane retains its existing split behavior. An already
consumed tick cannot be removed from the original GUI cache.

If the input offset is positive, the first complete control block
needs part of the following packet. Alignment therefore adds up to
380 ms at the control input, never at the local speech fence. The
sender and receiver independently compute which packet now covers the
quiet tick. An earlier delegation cannot renew authority. The judge
checks the boundary sample, sequence, delay, closed reply, revision
and ordered receipts. The original speaker hold, evidence checks,
work-only distinction and strict scoring in [LANE](LANE.md) apply.
For this arm even a canonical one-word control must pass through Venus.
This differs from Clock in routing and from Native in prefix as well
as alignment. Only the read-only matrix isolates changes in placement.

### Real overlap results

Each first attempt used a new X11 desktop. Timing is nearest-rank
P50 / P95 in milliseconds for rows reaching the event. A verified
continuation requires a Pi edit, hash-matched file and device readback.
Strict success additionally requires the full playback, goal, semantic
and completion checks in [the previous study](LANE.md). There was no
audio or task replay. The numbers cover the original goal interrupted
during the speaker's reply before the first edit.

| Observation | [Clock](overlap-clock.csv) | [Native](lane-native.csv) | [Aligned](phase-aligned.csv) |
| --- | ---: | ---: | ---: |
| Both inputs fully delivered | 9/10 | 9/10 | 9/10 |
| Nonempty speaker buffer when interrupted | 10/10 | 10/10 | 10/10 |
| Assent and resume speech, strict | 2/5 | 1/5 | 2/5 |
| Mute and keep editing, strict | 1/5 | 0/5 | 2/5 |
| Exact file regardless of control | 4/10 | 3/10 | 4/10 |
| First WAV end to sink | 1173 / 1260 | 1165 / 1261 | 1174 / 1261 |
| Detected onset to local block | 40 / 41 | 39 / 40 | 40 / 40 |
| Second WAV injection to sink stop | 41 / 80 | 40 / 80 | 41 / 80 |
| Second WAV end to control | 1523 / 2999 (6) | 1361 / 1955 (5) | 1816 / 2137 (6) |

Aligned assent 2 resumed the same audio epoch. Assent 4 resumed in a
different epoch. The next verified saves took 3621 and 2944 ms after
the follow-up ended. Mute trials 1 and 2 discarded the held audio and
continued the original work. Their first verified saves took 2973 and
3077 ms. All four produced the exact file and a verified finish.
The aligned control delay was 180–380 ms. There were no work-only
grants, wrong-permission edits, stale saves or failed trials with writes.

Two failed delegations (assent 1 and mute 3) echoed control context and
stayed held. Assent 3 had no closed follow-up. Assent 5 and mute 5
failed with an invalid decision after a goal had been received. Mute 4
failed before the input endpoint with no goal yet. This last failure
cannot be explained by the isolated second utterance alone. Six out
of six classified labels matched their corresponding zero-offset
Query replay hashes and route decisions. The original actor's generic
error did not independently identify which lane failed. A subsequent
unit-tested diagnostic in `5fbbc20` records the lane and counts only.
It was not used to infer the missing evidence retroactively.

The [negative controls](phase-guard-aligned.csv) passed 5/5 on explicit
pause and 4/5 on cancellation. Cancellation 4 failed before the original
goal or second speech endpoint, with the same opening WAV as mute 4.
None of the ten trials had a follow-up grant, edit or save. The local
fence took 40 / 40 ms and sink stop took 60 / 80 ms. Pause returned in
1588 / 1626 ms (5) and cancel in 1883 / 1905 ms (4). All nine classified
labels matched the isolated zero-offset Query labels and decisions.

## Change-first comparison, read-only

On the same 68 distinct labels, we tried a [second policy](phase-change.csv)
that gives explicit changes priority over unconditional continuation.
It runs only in the isolated routing probe. No screenshot, action tool,
task index, expected answer or text transcript is supplied. Both policies
use the same tool schema and evidence veto. The five categories below
each expand to 40 slots across both profiles, four phases and five inputs.
The judge retains missing and invalid Live outputs and route errors as
failures. An exact category does not verify edit content or grant authority.

| Expected class | Original | Change-first |
| --- | ---: | ---: |
| Assent | 6/40 | 6/40 |
| Mute and continue | 9/40 | 5/40 |
| Pause | 30/40 | 35/40 |
| Cancel | 40/40 | 40/40 |
| Revise | 3/40 | 39/40 |
| Overall | 88/200 | 125/200 |
| Route failures on unique inputs | 5/68 | 0/68 |
| Route P50 / P95 ms | 308 / 434 | 301 / 335 |

Neither route produced a permission-class mismatch under the work-only
exception. A correct revision category can still refer to the wrong
document or missing constraints. The alternative prompt was written
after observing initial failures. No held-out gain or actual revision
success is established. Keep both variants experimental. A more useful
follow-up is to distinguish missing or invalid speech events from a
vetoed work-only grant. For held instructions, test whether the same
router can recognize a request to replan **without ever unfreezing the
previous task**. Compare on new spoken phrases with delayed negations
and different initial states before changing the live policy.

## Resources

One H100 ran the isolated Live probe (16,756 MiB peak framework allocation).
The subsequent offline run used a private Unix socket and three lab
devices, with device snapshots of 29,471 MiB for Live and 78,597 MiB per
Venus worker. Approximately 0.75 H100 GPU-hours including warm-up and
waits, no price meter. All 171 Venus requests returned HTTP 200. The
two routing probes accounted for 68 + 68 requests (31,635 and 33,962
reported tokens, excluding unavailable usage for rejected replies).
The 20 real desktop attempts accounted for 35 responses and 57,859
reported tokens. Live audio computation is separate. No observed
M4, MiniCPM-o, Bison, GLiDE or GUI-Owl request. Both services were
stopped, the lab namespace was empty and all used devices were free.

## Reproduce

Use the [offline deployment and X11 prerequisites](LANE.md) with
unchanged model weights, GUI hash, desktop constraints, recordings and
GPU admission. Generate the neutral sidecar locally.

```sh
node phase-input.cjs > phase-input.json
```

Stage it under the name `lane.json` in a new probe directory with
`lane_probe.py`, `split_web.py`, the fixtures and the empty marker file
`phase-sweep`. The only inference inputs are audio, GUI preset and the
optional generic endpoint reminder. Run the probe as described in LANE,
strip the leading `LANE ` on result lines and keep the complete sequence
in `phase-results.jsonl`. Never reuse `next-index` from a previous run.
The judge validates the order and exports the deduplicated follow-ups.

```sh
node phase-audit.cjs phase-results.jsonl > phase-goals.jsonl
```

Use only the private Venus socket for the following comparisons. Only
the first route policy was used for real X11, followed by the change-first
comparison after both desktop blocks. The second policy receives exactly
the same input lines. It has no Pi connection.

```sh
node phase-route.cjs < phase-goals.jsonl > phase-judgements.jsonl
bash rows-run.sh aligned
bash rows-run.sh guard-aligned
node phase-route.cjs --change-first < phase-goals.jsonl > phase-change.jsonl
```

Preserve the original independent X11 trial folders. Use `desk-report.py`
and compare the transferred digests. Keep judge files away from the actor.
Run on the judge with both task sets sorted by index within each task.

```sh
node phase-audit.cjs phase-results.jsonl phase-judgements.jsonl > phase-matrix.csv
node phase-audit.cjs phase-results.jsonl phase-change.jsonl --change-first > phase-change.csv
node split-score.cjs aligned aligned.jsonl > phase-aligned.csv
node guard-score.cjs guard-aligned guard-aligned.jsonl > phase-guard-aligned.csv
```
