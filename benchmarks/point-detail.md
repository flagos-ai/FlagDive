# Can a closer look improve the first click?

This is an opt-in diagnostic on disposable Chromium pages. It uses a single
MiniCPM-o 5.5 actor and the existing Pi dispatcher. The actor gets the
original text instruction and screen pixels. No locator, application
semantics, extra decision model, desktop credentials or live microphone.
Only the independent judge reads the recorded pointer events and final
selection after the actor shuts down. No upstream benchmark is loaded.

## Protocol

Use [the frozen order](point-detail-plan.csv) once, top to bottom.
It alternates 24 randomized checkbox layouts with 24 paired list boxes.
Each fixture uses every ordering of the three arms four times. Each
attempt gets an independent browser context and the same six-step limit.
Compare opening JPEG digests and first proposed point hashes. Preserve
failures, missing clicks and any mismatched pairs. Do not retry a row.

Run the following from a clean checkout with the patched service forwarded
to loopback on port 51284 and Playwright 1.61.1 installed separately.
Use the module directory as `PW`, a new private output directory and the
seed, fixture and three conditions in each row.

```sh
node tests/browser-options.cjs "$PW" "$seed" grouped 4 "$condition" solo "$fixture" 6 none
```

| Condition | How the first proposal is handled |
| --- | --- |
| direct | Ordinary dispatch and a fresh pixel comparison |
| full | Deny the initial click and offer the same full view again |
| zoom | Deny the initial click and offer a 2× view centered on the proposed point, shifted inside the original image |

The extra view is available only when the first nonempty decision is a
single well-formed left click. Other proposals use the existing policy.
Both extra views use the same decoder, JPEG quality, output dimensions
and four-slice cap. The negative receipt describes the coordinate frame.
The subsequent decision must contain just one left click informed by the
receipt. All other responses stop the experiment without a fallback click.
Pi validates the new call, and its point is mapped to the original image.
Every pointer input requires a fresh match to the full observation.
Remaining decisions see the full screen. A changed frame can also reflect
unrelated animation. A crop may exclude a distant target entirely.

Measure exact final selection per scheduled attempt, requested first press,
other and outside presses, no press, incorrect DONE, extra views and bytes,
receipt consumption, and first-input and elapsed P50/P95 by fixture and arm.
Report absent timings separately. Preserve both unconditional results and
matched first proposals. Different receipt text and context can affect the
comparison. This screenshot diagnostic uses one image per 1,000 ms unit.
It cannot demonstrate continuous video performance or an Arena score.

## Geometry controls

```sh
FD_POINT_PLAYWRIGHT="$PW" node --test tests/verified.test.cjs
```

16,016 synthetic coordinate conversions stayed inside the visible
rectangle and within one pixel per axis. A scripted transport used the
actual rendered JPEG for 20 pairs in Chromium. All 40 pointer events
were trusted and within two pixels per axis of their fixture centers.
Only this calibration test uses a colored patch and scripted points.
No live model success is inferred.

## Frozen live results

**Keep direct dispatch as the default.** Zoom finished 2/48 layouts
correctly, compared with 11/48 direct and 1/48 with another full view.
The only numerical advantage over the full view came from a layout on
which neither review was offered. This result applies to the combined
review policy on these forms. It does not isolate visual acuity.

[All 144 attempts](browser-point-detail.csv) used the predeclared order
and revision `5ab42c3`. There were no retried or missing attempts. All 48
triples matched on the starting JPEG and the first proposed left-click
point digest. The matched and scheduled denominators therefore coincide.
The actor had text instructions, real Chromium screenshots with silent
PCM, the patched service and Pi. It received no DOM values, selector
addresses, target locations or judge feedback. No coordinate assistant
or additional decision model participated.

### Outcomes

Hit means the first observed left press landed on either requested option
or checkbox label. Other means a different option or label. Outside means
neither. Absent means no left press was observed. Exact compares the
entire sorted final selection against the original task after shutdown.
A DONE claim alone earns nothing. All attempts remain in the denominator.

Timings are nearest-rank P50 / P95 from trial start, including model
connection. First input excludes waits and terminal claims. It was
observed 48, 13 and 20 times respectively. Elapsed includes the final
receipt drain and early stops. Stopping without an input can yield a
shorter elapsed time than completing a task.

| Layout | Arm | n | Hit | Other | Outside | Absent | Exact | Wrong DONE / DONE | First input ms | Elapsed ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| all | direct | 48 | 14 | 11 | 23 | 0 | 11 | 6 / 11 | 893 / 1001 | 3016 / 6137 |
| all | full | 48 | 1 | 2 | 10 | 35 | 1 | 0 / 0 | 1418 / 3796 | 1877 / 5006 |
| all | zoom | 48 | 0 | 4 | 16 | 28 | 2 | 1 / 1 | 1487 / 1696 | 1923 / 4771 |
| checks | direct | 24 | 10 | 6 | 8 | 0 | 7 | 4 / 9 | 935 / 1001 | 2759 / 4646 |
| checks | full | 24 | 0 | 0 | 0 | 24 | 0 | 0 / 0 | — | 1850 / 1957 |
| checks | zoom | 24 | 0 | 0 | 0 | 24 | 0 | 0 / 0 | — | 1845 / 2078 |
| lists | direct | 24 | 4 | 5 | 15 | 0 | 4 | 2 / 2 | 868 / 955 | 3418 / 15964 |
| lists | full | 24 | 1 | 2 | 10 | 11 | 1 | 0 / 0 | 1418 / 3796 | 3432 / 5194 |
| lists | zoom | 24 | 0 | 4 | 16 | 4 | 2 | 1 / 1 | 1487 / 1696 | 3552 / 5511 |

### Matched comparison

Paired differences are percentage points of all 48 layouts. The last
column is an exploratory two-sided exact sign test over discordant
layouts, without adjustment for multiple comparisons. The two fixture
families share templates. These numbers cannot establish general GUI
performance.

| Reference | Outcome | Zoom only | Reference only | Tied | Δ pp | Paired p |
| --- | --- | --- | --- | --- | --- | --- |
| direct | requested first press | 0 | 14 | 34 | -29.17 | 0.0001 |
| direct | exact final | 1 | 10 | 37 | -18.75 | 0.0117 |
| full | requested first press | 0 | 1 | 47 | -2.08 | 1.0000 |
| full | exact final | 2 | 1 | 45 | +2.08 | 1.0000 |

### What prevented clicks

An offer is a request for a second view. A confirmation means the
replacement proposal passed the single-click gate. Bytes are the total
encoded review JPEG sizes. Review latency is measured only for confirmed
proposals, from the offer through remapping. Applied counts are protocol
acknowledgements, including refused calls. They do not imply physical
execution.

| Layout | Arm | Offered | Confirmed | Bytes | Review ms | Calls | Applied | Reopened trials |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| all | direct | 0 | 0 | 0 | — | 263 | 263 | 2 |
| all | full | 47 | 12 | 2743474 | 538 / 570 | 237 | 237 | 1 |
| all | zoom | 47 | 19 | 3050337 | 607 / 842 | 242 | 242 | 1 |
| checks | direct | 0 | 0 | 0 | — | 112 | 112 | 0 |
| checks | full | 24 | 0 | 1532544 | — | 76 | 76 | 0 |
| checks | zoom | 24 | 0 | 1248595 | — | 78 | 78 | 0 |
| lists | direct | 0 | 0 | 0 | — | 151 | 151 | 2 |
| lists | full | 23 | 12 | 1210930 | 538 / 570 | 161 | 161 | 1 |
| lists | zoom | 23 | 19 | 1801742 | 607 / 842 | 164 | 164 | 1 |

- Full stopped 35 times without a press. The next decision contained a
  pointer plus wait 13 times, pointer plus finish 10 times, all three 11
  times, and type alone once. Zoom stopped 28 times with the same patterns
  11, 7, 9 and 1 times. Across both arms, 61/63 stops had multiple calls.
  The ledger records tool names at the next unit boundary. It cannot
  prove that a rejected pointer would have hit the target.
- Both review arms stopped on **every checkbox layout**. All 48 of these
  responses mixed calls. No confirmed crop click was tested on a checkbox.
  All 19 zoom confirmations were on lists. None hit a requested option on
  the first press. One reached the correct final state after later actions
  (layout 16). Full had one first hit and one correct final state among 12
  confirmations, on different layouts.
- Layout 4 did not qualify for review. Its initial malformed pointer
  preceded the first recorded candidate point. Direct and zoom both
  eventually succeeded. On the 47 layouts where both reviews were
  offered, exact counts were **10 direct, 1 full, 1 zoom**.
- The actor can reopen its connection after the existing focus check
  withholds typing. This happened within the original attempt on layouts
  4 and 8 for direct and layout 4 for both reviews. These four trials
  lasted 9,294–17,112 ms. Exact outcomes with a single actor context
  were 10/46 direct, 1/47 full and 1/47 zoom. No form was reset.
- Direct finished correctly on 10/14 first hits and 1/34 first misses.
  Wrong DONE claims and missed recovery remain open problems.

The scripted geometry control above passed again. It checks the coordinate
transform and the browser input path. It cannot show whether the user
target lay inside a particular live crop. The traces contain hashes of
candidate points, so target visibility inside each crop is unknown.

For a future diagnostic, keep fresh-frame and single-writer checks. Test
a generic confirmation turn with a restricted tool set and a safe way to
decline or return to a fresh full view. Keep measuring proposed points,
actual presses and verified outcomes separately. Do not replay the
original click or use target labels to decide which action to admit.

## Second pass · bounded recovery

The instructions above the first results describe revision `5ab42c3`.
To reproduce that policy, use that revision. The following protocol
applies to the new opt-in review paths. Reuse the exact same plan and
command, including direct, full and zoom in the recorded order, one
attempt each, six posted steps, four slices and the same actor. No new
model, DOM feedback, target-specific rule or coordinate assistant.

- Keep direct as a contemporaneous control. Full and zoom both allow
  one leading click followed by at most one empty wait and one empty
  finish, in that order if both occur. The tails are still refused
  separately. They cannot execute or complete the task.
- An unusable confirmation can get one fresh full-screen proposal
  after its refusal. Require matching pixels, current receipts, a new
  valid click and the original Pi writer. A late receipt, cancellation,
  failure signal, stale screen or second unsuccessful review ends this
  route. Never send the old click as a fallback.
- On an unchanged click, report its normalized full-view location and
  the absence of visible progress. Block repeats within one coordinate
  bin until the screen changes. Use the existing screen-effect check
  before accepting a finish. Stable pixels can hide an effect.
- Count first presses, exact final selections, incorrect finish claims,
  absent presses, confirmed tails, fallback attempts and new click
  locations. Distinguish a new location, a changed screen and a correct
  final result. The judge alone classifies actual hits after shutdown.
  Compare all scheduled attempts and matched proposals separately.
  Report nearest-rank P50 / P95 and the number of missing observations.

A historical comparison includes changes since the frozen revision.
Compare against direct in the same pass first. Only full vs zoom within
a pass controls for the additional decision and recovery policy, and the
two receipts still describe different image frames.
