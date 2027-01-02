# Does showing the previous click help repair a miss?

**Keep the cue off by default.** A ring on the first post-click image
did not improve final correctness in these 40 paired layouts. Only three
pairs disagreed on the final score. This is a negative development result,
with too little evidence to claim that the cue hurts performance in general.

| Task | Arm | Exact final | Exact after first miss | Wrong DONE / DONE | First input P50 / P95 (ms) | Trial P50 / P95 (ms) |
|---|---|---:|---:|---:|---:|---:|
| Checkboxes | Plain | 6/20 | 0/12 | 3/6 | 890 / 952 | 2758 / 5853 |
| Checkboxes | Ring | 6/20 | 0/12 | 3/6 | 893 / 959 | 2721 / 6068 |
| List boxes | Plain | 3/20 | 2/18 | 0/0 | 856 / 940 | 3040 / 6181 |
| List boxes | Ring | 2/20 | 1/18 | 1/2 | 866 / 953 | 4179 / 5344 |
| Both | Plain | 9/40 | 2/30 | 3/6 | 883 / 952 | 2770 / 6181 |
| Both | Ring | 8/40 | 1/30 | 4/8 | 886 / 959 | 3645 / 6068 |

All 40 pairs started with identical pixels and the same first trusted
press. Ten hit a requested option, twelve hit another option and eighteen
missed the controls. Both arms finished correctly on seven layouts, only
plain on two, only the ring on one and neither on thirty. One additional
checkbox run per arm reached the correct state and then lost it. The
ledger counts final selections even when the model never posted DONE.

The service acknowledged 209/209 calls in plain and 248/248 with the ring.
Calls include declined proposals. The ring arm had fewer no-call units
(59 vs 82), more one-action refusals (52 vs 38) and more trials with a
repeated left press at identical coordinates (18 vs 16). The event rates
are conditional on how long the actor kept trying. More activity did
not reliably produce a correction. Per-image rendering P50 / P95 was
16 / 19 ms for both arms across 127 plain and 138 marked images.

Rows 66 and 67 both encountered an invalid pointer proposal followed by a
typing proposal before the first click. They used the existing field check
and reopened the actor. Neither typed text. Both reached the six-click cap.
Their results and wall time are included. The other 78 runs had one actor
connection each. No operator intervened or retried a trial.

## What the ring tells the model

After a click, double click or right click, the next decision can see a
hollow ring at the coordinates sent to Chromium. It gives no indication of
success. This tests a narrow idea from [MiniSkydive's pointer
feedback](https://github.com/MiG-NJU/MiniSkydive/blob/55382bfa4b0734debf00c2dde039a44ac342f878/src/skydive_agent/agent/runtime.py#L144-L177).
No upstream implementation is bundled.

Both arms decode and encode the same kind of 1920 × 1080 JPEG in an
isolated blank renderer, with the same quality setting. The plain arm
omits the ring. Everything else uses the original pixels, including
pre-dispatch freshness checks, click guards, effect receipts, retries
and the final drain. A cue belongs to exactly one returned observation.
Even a declined first proposal consumes the cue. A retry on that observation
receives the original JPEG. Earlier images can remain in model context. It
also cannot separate occlusion or local compression changes from any
benefit of a visible location.

The two offline forms have eight shuffled labels. One asks for an exact
pair of checkboxes. The other asks for one choice in each of two list
boxes. Both allow the normal keyboard and mouse tools. Each actor receives
only a text instruction and screenshot observations. It has no access to
the answer, DOM, accessibility tree or independent judge. The judge reads
the final selections and trusted left-button event log after closing the
actor. It classifies presses by the browser target, including associated
labels. This is stronger evidence than a change in image bytes. A click
on the requested option can still toggle it off.

## Protocol and reproduction

The [run ledger](browser-pointer.csv) lists the original order including
failures. The two modes run back-to-back on each seed, with ten starts
per mode per fixture. Each run uses a fresh browser and actor with a
six-step cap including waits and terminal actions. No layout was used for
a second attempt. The seed, request and initial JPEG digest match between
arms. The schedule was fixed before testing. The ledger test recomputes
its SHA-256 and checks pairing and outcome invariants.

The run used commit `7a63477`, Node 22.23.1, Playwright 1.61.1 and Chromium
149.0.7827.55 on macOS. The patched MiniCPM-o 5.5 service must support
explicit receipts, one screenshot per silent 1,000 ms unit and four image
slices. Units are sent in lockstep without wall-clock pacing. Pi is the sole
executor. This path does not use a grounding service, M4 or another decision
model. The realtime 10 FPS pipeline and upstream evaluators are unchanged.
The result measures neither speech responsiveness nor official scores.

Use a local Playwright package with its Chromium installed. Forward an
authorized compatible service to loopback port 51284 for model trials.
Use the PR head for the checks and the ledger. The following commands
replay the full schedule, making new model requests with fresh state.

```sh
npm ci --ignore-scripts
PW=/absolute/path/to/playwright
node tests/browser-geometry.cjs "$PW"
node tests/pointer-canvas.cjs "$PW"
node --test tests/pointer-view.test.cjs tests/verified.test.cjs
python3 - "$PW" <<'PY'
import csv, subprocess, sys
with open("benchmarks/browser-pointer.csv") as ledger:
    for row in csv.DictReader(ledger):
        subprocess.run(["node", "tests/browser-options.cjs", sys.argv[1],
                        row["seed"], "grouped", "4", "off", "solo",
                        row["fixture"], "6", "none", row["mode"]], check=True)
PY
```

The optional last argument accepts `plain` or `mark`. Omit it to disable
both rendering and the extra view check. The unmodified path is a distinct
condition. Neither diagnostic mode is enabled in the desktop product.

## Reading the ledger

- `exact` compares the final selected set to the requested set.
  `ever_matched` tracks correct intermediate selections. `wrong_done`
  means that the actor posted DONE with an incorrect final selection.
- `same_first_press` requires both first trusted left presses to have
  identical coordinates. `outside` means no option was hit, and `other`
  denotes a nonrequested option. Missing presses are separate.
- `revisited` counts a return to a previously logged selection after a
  change event, excluding the initial state. Repeated presses use exact
  coordinates, so a nearby miss may count as a new point.
- `first_input_ms` measures startup through first dispatch, excluding
  WAIT and terminal actions. `elapsed_ms` includes setup from the trial
  clock, model connection, all steps and receipt drain, excluding browser
  launch and the post-close judge. Both include unsuccessful runs with
  observations. Percentiles use nearest ranks.
- `render_ms` lists per-image projection times. `tool_applied` counts
  server acknowledgments, including refusals. It is not an input count.
  `posts` records the steps that reached the driver.
