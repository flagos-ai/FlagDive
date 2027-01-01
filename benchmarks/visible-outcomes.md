# Can a screenshot challenge an early finish?

This is an opt-in diagnostic on locally generated browser controls. It uses
the patched MiniCPM-o 5.5 service with four screenshot slices. It does not
change the Arena operator, the OSWorld runs or the default desktop policy.
There is no additional decision model, grounding service or DOM feedback.

## Read-only controls

Run with a private service forwarded to loopback port 51284 and a local
Playwright package with Chromium installed.

```sh
node tests/visible-outcomes.cjs /absolute/path/to/playwright fb30e91da3b8be36 4
```

Each of four layouts gives three matched pairs. One or both required
checkboxes are selected, one character of a field differs or matches,
and a drop-down shows the other option or the requested one. The fixture
checks the controls before taking 1920 × 1080 JPEGs. A seventh request
per layout reuses the correct text image but also asks for verified disk
persistence. There is no disk evidence in these pixels.

The [28 observations](visible-outcomes.csv) are in seeded presentation
order. Each uses a fresh context, the original request, one image and
only a read-only evidence tool. The observer never sees expected labels,
action history or a grader. All 25 tool calls received negative receipts.
Three sessions had no usable observation. The median elapsed time was
1,011.5 ms and the nearest-rank P95 was 1,086 ms including connection and
drain. These latency measurements do not include a follow-up actor.

| Expected | Satisfied | Contradicted | Uncertain | Unavailable |
| --- | ---: | ---: | ---: | ---: |
| Visible match | 11 | 0 | 0 | 1 |
| Visible mismatch | 1 | 9 | 0 | 2 |
| Persistence unknown | 4 | 0 | 0 | 0 |

Both images were classified correctly for 9/12 pairs. All four requests
requiring persistence got false reassurance. A visual match alone cannot
certify a file save. Verify durable effects separately.

## Operator experiment

The optional `outcome` mode of [browser-options.cjs](../tests/browser-options.cjs)
holds the first admissible finish, reports it as withheld, drains the
session and asks the same model to examine the current image. It permits
at most one such review per task. Missing, malformed or uncertain results
leave the task unverified. A positive reading limits the next actor to a
fresh terminal decision. A contradiction blocks completion until an
action returns a changed image. An unrelated visual change could also
release this block. Only the independent final check measures correctness.

Pi still validates each proposal. The executor compares the current view
again before submitting a reviewed action. It never replays a write on a
missing receipt. Request, model and image evidence stay separate from the
fixture's DOM checks. This mode remains experimental.

## Matched browser actions

Each layout requests two out of eight choices. The operator gets the
English request and screenshots. It may submit up to six actions in
offline Chromium, including a terminal action if proposed. Only the
independent DOM check after the actor closes establishes the final set.
A correct set without DONE counts in the exact column only. The terminal
claim has its own denominator. Elapsed times include setup of the actor
and drain on both correct and incorrect attempts.

The [trial rows](browser-outcomes.csv) have four independent layouts,
each repeated under four correlated tool settings per mode. Bit 0 of
`arm` splits pointer tools and bit 1 enables slot guidance. Each layout
rotates [0, 1, 3, 2] by adding its index modulo four. Use a clean checkout
at 6e35f29 for off and review. For confirm apply only the confirmation
diff to that revision using `git diff -U1 cdade59^ cdade59 | git apply -C1 -`.
An unrelated robot control change landed before the confirmation commit.
This reconstruction matches both tested operator files byte for byte.

Run the following for each distinct seed and its zero-based layout index.
Off and review alternate which goes first. The later confirm pilot used
layouts 0, 2, 1, 3, after the first two modes for each corresponding
layout. It changed the available tools and confirmation instructions
together. Shared warm service state and ordering could influence results.

```sh
node tests/browser-options.cjs "$PW" "$SEED" "$INDEX" 4 off solo
node tests/browser-options.cjs "$PW" "$SEED" "$INDEX" 4 outcome solo
# On the checkout with the confirmation diff
node tests/browser-options.cjs "$PW" "$SEED" "$INDEX" 4 outcome solo
```

| Mode | Exact | DONE | Wrong DONE | Reviews | Elapsed P50 / P95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Off | 2/16 | 3 | 1 | 0 | 2727.5 / 6891 |
| Review, executor blocks edits | 2/16 | 0 | 0 | 3 | 4354 / 7133 |
| Confirm, also hide write tools | 2/16 | 1 | 1 | 4 | 3496 / 6936 |

The same two cases reached the correct final set in each mode. Both
were on the same layout. With review, fresh actors attempted more clicks
and the executor withheld them. With confirm, neither correct case
posted a terminal action. The only posted DONE with confirm followed two
clicks outside all choices and zero changes. All seven visual checks
reported satisfaction, including three on incorrect pages. No check
triggered a correction. All 270 actor and seven evidence calls had
applied receipts. Transport acknowledgment did not imply progress.

These small, exploratory comparisons show no improvement in final state
or completion reporting. They provide no basis to enable either review
mode in the default operator. No task-specific recovery policy was added.

## Does a new reader recognize the final state?

These reruns reuse the [same 20 layouts and two requests per layout](slot-probe.md#same-screen-different-requests).
They are development data. The actor still had six posts including waits
and terminal actions, the short navigation groups, a fresh offline Chromium
page, four slices and the patched MiniCPM-o 5.5 service. The 1000 ms
media unit contained silence and a screenshot. There was no microphone,
live video, AX, grounding service or other decision model. These runs
took place during guest startup, with a shared warm service. The operator
had no path to the judge. Only the judge read the DOM after shutdown.

Run at the revision below, in CSV order, using the columns `seed`,
`fixture` and `order`. Order specifies the first of the two fresh readers.

```sh
node tests/browser-options.cjs "$PW" "$SEED" grouped 4 nav solo "$FIXTURE" 6 "$ORDER"
```

### Fresh judgment after the actor closes

[40 trials at c06c00e](browser-closing.csv) had the same initial JPEG
hashes as their earlier counterparts. Both readers saw the same stable
final image, the original request and no action history. They received
no other reader's output. The first reader was always confirm for
`keyboard` and evidence for `keyboard-alt`, so order and request variant
are confounded.

* The actor met both selection and keyboard requirements on 13/40.
  All 13 used the full budget. Both actual DONE posts were wrong.
  All 326 actor calls had applied receipts. One trial used a pointer.
* Of 34 attempts reaching the cap, only successful attempts produced
  a finish name during receipt drain. Three produced that name alone,
  three also proposed a key and seven successes produced only keys.
  Late names are telemetry with unvalidated arguments. The session had
  already sealed input. None of these calls count as a decision.
* The fresh confirm reader could only finish or fail. It returned one
  valid failure on an incorrect state and zero finishes. Of 39 unavailable
  results, 28 had no call, ten had one unusable call and one had two.
* The evidence reader reported satisfaction on 12/13 correct and **18/27
  incorrect** states, contradicted one incorrect result and returned no
  usable verdict on nine. A screenshot alone cannot attest to how an
  input was made.

Median / nearest-rank P95 elapsed time in ms was 3044.5 / 4085 for the
actor, 890 / 1056 for confirm and 944 / 1015 for evidence. Readers
include their own connection and drain, excluding image stability checks.

### Reading the displayed values

[20 new attempts at c621638](browser-readback.csv) used only the first
request per layout in the previous ledger. The actor succeeded on 5/20.
Both readers received a matching final JPEG on all 20 trials. Each could
only describe the current values. The blind reader had no task text.
The brief reader also saw the original request. Each ran first on five
layouts of each request variant.

| Reader | Returned text | Named exactly the selected options | Named exactly the requested options on a mismatch | P50 / P95 ms |
| --- | ---: | ---: | ---: | ---: |
| Blind | 17/20 | 4/20 | 0/15 | 1063.5 / 1136 |
| Brief | 10/20 | 5/20 | 0/15 | 970.5 / 1104 |

Both named the selected set on three screens, blind alone on one and
brief alone on two. Neither did so on 14 screens. The offline check
matches the set of option words in the response, ignoring other words.
It cannot verify field binding, order, negation or a claim of uncertainty.
Returned text includes any nonempty in-bounds string. Raw responses
were discarded. This small probe does not establish that the request
caused the false satisfaction reports. Neither reader is a reliable
replacement for independent verification.
