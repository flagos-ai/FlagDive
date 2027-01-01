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
