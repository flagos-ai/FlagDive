# Can a blind observer read what a click changed?

## Exploratory run

[The first 40 new browser trials](browser-changes.csv) used commit
`12308d2`. The checkbox actor finished correctly on 9/20 and the list actor
on 7/20. Together the actors had 177/177 acknowledged calls, 16/40 exact
final states and 6 incorrect DONE claims out of 11. First input P50 / P95
was 885 / 1328 ms across 39 trials with a physical input. Actor time was
2991 / 4678 ms across all 40. Row 26 had three declined proposals and
zero posts. The other 39 started with a left click.

| First press | Exact final | Count |
|---|---:|---:|
| Requested control | 12 | 14 |
| Other control | 2 | 5 |
| Outside | 2 | 20 |
| No press | 0 | 1 |

Only three first presses changed an unintended value. One of those three
was corrected by the end. Hitting a different option without changing
its value is a separate case. Row 25 produced a localized visual change
without a selection change. Keep it in the actor results and exclude it
from changed-label coverage. Of 18 cropped pairs, 17 had a trusted
selection change. The crop ran first on nine of these.

| Changed control | Full frame mentioned changed label | Crop mentioned changed label |
|---|---:|---:|
| Checkbox | 1/10 | 10/10 |
| List | 3/7 | 1/7 |
| Combined | 4/17 | 11/17 |

Neither version had a clean word match on any of the 17 pairs. Every
full-frame answer mentioned all eight labels. This does **not** establish
that the model believed they were all selected. In a separate synthetic
probe it explicitly described one item as checked and another as unchecked.
The word scorer counted both. Original transcripts were intentionally
discarded, so those rows cannot be relabeled. A prompt-only JSON request
also yielded zero usable arrays across eight calibration views. These
calibrations are excluded from both cohorts.

## Typed observation

The separate `selection` screenshot policy exposes only the read-only
`read_selection` tool. Its required `labels` argument is an array of strings.
The session requires one call and one argument. The client rejects prose
in place of an array, duplicate entries, surrounding whitespace, control
characters and oversized results. A returned empty array is distinct from
no acceptable response. All returned strings are untrusted observations
with no input or completion authority.

On each eligible frame the new run uses both the free-text and typed
policies on the same two images. `compare` is the first policy and `order`
is the first view in each policy. The protocol changes the system
instruction, task-neutral query and schema together. This comparison
cannot isolate the effect of schema alone. Typed scoring checks the
complete labels verbatim. Any invented label counts against precision.
Text scoring ignores out-of-vocabulary words. The metrics measure the
usability of each interface without a natural-language parser.

[The paired follow-up](browser-selection.csv) at `9188679` used 40 fresh
layouts and assigned ten trials per order of policies and views. These are
different requests from the exploratory run. The actor had already stopped
before the readers ran. **There is no test of reader feedback improving
actor decisions here.**

| Actor | First hit / other / outside | Exact final | Wrong DONE / DONE | Calls applied | First input P50 / P95 ms | Trial P50 / P95 ms |
|---|---|---:|---:|---:|---:|---:|
| Checkboxes | 12 / 1 / 7 | 10/20 | 3/6 | 74/74 | 867 / 954 | 2612 / 2897 |
| Lists | 0 / 8 / 12 | 0/20 | 1/1 | 129/129 | 853 / 930 | 3434 / 6249 |
| Total | 12 / 9 / 19 | 10/40 | 4/7 | 203/203 | 855 / 935 | 2627 / 4797 |

There were 15 crops but only 14 trusted first changes. Row 10 had a
visual change without a new selection. Of the 14 eligible pairs, 13
were checkboxes and only one was a list. The array policy ran first on
eight. The full screenshot ran first in six. Both readers ran on the
same post-click pixels within each view.

| Reader | Returned | Contains | Clean | All | P50 / P95 ms |
|---|---:|---:|---:|---:|---:|
| Full text | 3/14 | 3/14 | 0/14 | 0/14 | 901 / 1214 |
| Crop text | 13/14 | 13/14 | 0/14 | 0/14 | 976 / 1234 |
| Full array | 14/14 | 14/14 | 14/14 | 14/14 | 1027 / 1098 |
| Crop array | 14/14 | 14/14 | 14/14 | 13/14 | 943 / 996 |

Rows 27 and 33 changed an unintended control and left it selected.
Both blind typed readers identified that value afterwards. The actor
recovered none of its 28 missed first presses. These data favor testing
structured full-screen observations as evidence for replanning. A visible
selection alone cannot prove the task is done. A roughly one-second
reader on every action would also add a substantial serial delay.

## Unseen labels and selection counts

[Transfer check at `bf8a92d`](selection-transfer.csv) used full frames
and only the typed reader. Twenty new label layouts each had three states
in shuffled order. A fresh model session saw an image without the requested
state or an action interface. The fixture generated the state and verified
it in the browser after the reader closed. Native Chromium checkboxes
and multi-select lists used six labels containing a word and a number.
The images were stable through each observation.

| Control | Empty | One selected | Two selected | Exact | P50 / P95 ms |
|---|---:|---:|---:|---:|---:|
| Checkbox | 10/10 | 10/10 | 10/10 | 30/30 | 996 / 1117 |
| Multi-select | 10/10 | 10/10 | 8/10 | 28/30 | 986 / 1127 |
| Combined | 20/20 | 20/20 | 18/20 | 58/60 | 991 / 1117 |

Both errors (rows 35 and 42) returned just one of two selected values.
All 60 responses were arrays, including the empty cases, with 60/60
acknowledged calls. This is a read-only check on 20 correlated groups
of large, visible controls. It gives no evidence about hidden items,
duplicate labels, the ability to act or how well a running session uses
these observations. Run with the same dependency and service setup below.

```sh
node tests/selection-transfer.cjs "$PW" 4f11d0cdafc2d840
```

## Interpretation

This tests whether a second, task-blind invocation of the same model can
name the changed selection. Its output never enters the actor. A fresh
reader lacks the original goal and the actor's history, so a missed label
does not by itself explain the actor's next action. A change in color can
also be focus, hover, animation or an unrelated update.

This diagnostic retains the initial JPEG and its successor in memory only if
the first post is a single left click. The actor continues with the usual
full screenshot, Pi dispatch and original six-step cap including terminal
actions. After shutdown, a blank offline renderer finds the bounding box
of all pixels with an absolute difference of at least 32 in any RGB channel.
At least 16 such pixels are required. The crop contains every such pixel,
adds context and spans at least half the original width and height. Broad
changes requiring the whole screen get no crop. The magnifier takes two
same-sized images of the same surface. Never use the crop as a coordinate
reference, grant or terminal verdict.

When there is a crop, both variants re-encode the current frame once at
JPEG quality 92 in native resolution. Each variant gets a new read-only
connection with a four-slice cap. Only the existing readback tool is
available. Neither reader receives the task, choices, initial frame,
click coordinates, other response or a DOM observation. The independent
judge reads event and control data after the last model connection closes.

A qualifying selection comes from a trusted change event after the first
click and before another pointer or key press. The judge reports three
levels of word coverage for prose using only the generated option vocabulary. Typed results must match label strings exactly.

- **Contains** counts a mention of the changed value.
- **Clean** additionally requires that no inactive option name occurs.
- **All** requires the full active set, which may span controls outside
  the crop. This measures the coverage lost to cropping.

These word checks cannot interpret negation or field binding. A reader can
name a label in order to say it is unchecked, which fails the clean test.
Missing returns count as misses on eligible pairs. Blank fields indicate
ineligible observations. No model text, image, document or pointer
coordinates appear in the ledger.

## Reproduction

The runs used Node 22.23.1, Playwright 1.61.1,
Chromium 149.0.7827.55 on macOS and a patched MiniCPM-o 5.5 deployment.
The service needs explicit receipts, text injection and quiet screenshot
support. Use its authorized loopback forward on port 51284. Each model
unit contains one screenshot and 1,000 ms of silence, without realtime
pacing. No microphone, speech, AX, GUI-Owl, M4 or second decision model.
These synthetic browser trials do not enter Arena or OSWorld scores.

Use the PR head with the [original trial ledger](browser-changes.csv).
For the paired follow-up, replace `browser-changes.csv` with
`browser-selection.csv` and append `row["compare"]` after `row["order"]`.
The local browser calibration and unit tests need no model. The Python
loop starts fresh sessions in the original randomized order.

```sh
npm ci --ignore-scripts
PW=/absolute/path/to/playwright
node tests/change-calibration.cjs "$PW"
node --test tests/change-view.test.cjs tests/verified.test.cjs
python3 - "$PW" <<'PY'
import csv, subprocess, sys
with open("benchmarks/browser-changes.csv") as ledger:
    for row in csv.DictReader(ledger):
        subprocess.run(["node", "tests/browser-changes.cjs", sys.argv[1],
                        row["seed"], row["fixture"], row["order"]], check=True)
PY
```

The schedule tests check both pre-run digests and all 40 seeds per cohort.
`elapsed_ms` covers the actor including startup and drain. It excludes
browser launch, the blind observations and the final judge. Reader times
include connect and drain separately. Timing percentiles use nearest ranks.
