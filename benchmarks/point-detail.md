# Can a closer look improve the first click?

This is an opt-in diagnostic on disposable Chromium pages. It uses one
MiniCPM-o 5.5 session and the existing Pi dispatcher. The actor gets the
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
