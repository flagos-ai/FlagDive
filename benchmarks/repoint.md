# What happens after a click with no visible change?

**Keep this opt-in.** With the same direct first click, starting a fresh
MiniCPM-o session alone recovered very few tasks. Switching subsequent
points to descriptive grounding helped considerably on these simple
forms. It still missed every initially incorrect press that changed the
image. The trigger had zero coverage on the earlier desktop pilot.

| Arm | Exact checks | Exact lists | Exact overall | First press on requested control | Exact after miss | Wrong / posted DONE |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct | 8/20 | 3/20 | 11/40 | 19/40 | 1/21 | 1/7 |
| Reset | 6/20 | 6/20 | 12/40 | 19/40 | 4/21 | 4/11 |
| On-demand | 10/20 | 15/20 | 25/40 | 19/40 | 16/21 | 1/21 |
| Assisted | 20/20 | 20/20 | 40/40 | 40/40 | — | 0/19 |

* All 40 layouts matched on initial screenshot across all four arms and
  on actual first press coordinates across the three direct starts.
  In 16 layouts all three direct starts saw an unchanged image. Exact
  outcomes there were 1/16 direct, 4/16 reset and 15/16 on-demand. On
  one additional list layout the direct control saw a visual change,
  while both reset arms saw none. The trigger is sensitive to rendering.
* Relative to direct, reset gained three layouts and lost two. On-demand
  gained 15 and lost one. Even after hitting the right control first,
  on-demand reached the final goal in only 9/19. The narrow trigger
  never intervened in those 19. One direct trial reached the correct
  state and then changed it again. Only final state counts.
* On-demand reset 17 times. Sixteen trials actually used the locator
  (35 lookups vs 80 with assistance throughout). Index 144 received the
  receipt for the initial click, reconnected, then produced three no-call
  events without a new proposal. Index 158 recorded a changed scene
  refusal. No retry filled either gap. The 731/731 applied call receipts
  include rejected proposals. They cannot establish visible progress.

### Timing

Milliseconds, nearest-rank P50 / P95. Include failed trials when the event
exists. First input measures dispatch from driver start. First change
measures the first different post-step image, including any focus changes.
Total includes connection and final drain, excluding browser launch and
offline judgment. A fast failure can lower this number.

| Arm | First input (40) | First change (n) | First to next input (n) | Handoff (n) | Total (40) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Direct | 899 / 966 | 981 / 1549 (40) | 552 / 652 (40) | — | 2751 / 4627 |
| Reset | 900 / 982 | 969 / 5440 (38) | 597 / 2622 (39) | 937 / 1767 (17) | 4499 / 8811 |
| On-demand | 896 / 959 | 981 / 3995 (39) | 598 / 3018 (39) | 920 / 1004 (17) | 4575 / 6755 |
| Assisted | 1301 / 1419 | 1338 / 1456 (40) | 925 / 1037 (40) | — | 3354 / 3729 |

Handoff includes checks, draining and reconnecting, before any next
proposal. The on-demand median was 5695 ms on the 17 trials with a
handoff. Assistance throughout delayed first input by about 400 ms
relative to on-demand but shortened the median total by 1221 ms.
Neither general desktop performance nor cost on other hardware follows
from this small sample.

### Separate checks after the freeze

At `9322585`, the offline surface test covered identical-pixel reload,
page closure, another tab before and after binding, and takeover. On a
separate, previously used smoke layout (`6d8d998202b940f5`, checks),
direct and reset failed. Both locator modes passed with two lookups each.
Each renewed context had one of one earlier calls acknowledged. These
four attempts only check wiring and are excluded from the table.

## What changed

The trigger uses exactly one bit of visual evidence. Was the first step
a single left click with identical before and after JPEG bytes? An
unchanged image cannot establish that an action was harmless. Limit this
experiment to disposable offline pages with reversible controls. It is
disabled in the OSWorld runner, Arena and the live desktop client.

* **Direct** uses MiniCPM-o points throughout. **Reset** starts the same
  way and can replace the connection once, still using direct points.
* **On-demand** shares the reset policy but enables GUI-Owl 4B after
  replacement. **Assisted** uses that locator from the beginning and
  never resets. On locator tracks, MiniCPM-o must describe the target.
  The locator receives that description and a PNG rendered from the
  actor's JPEG. It cannot choose actions or fall back to the old point.
* All arms use one Pi dispatcher at a time. On a qualifying transition,
  seal and drain the old model connection, require applied receipts for
  the prior calls and retire late proposals. Check the image before
  shutdown, before replacement and after connecting. Supply the original
  request and a short observation about the unchanged image. Do not
  forward a proposed action, coordinates, a verdict or a history of
  controls. Preserve the input, shortcut and write guards and the total
  step limit. Reject the same point on the unchanged screen. This changes
  context, reminder and repeat protection together.
* The trigger never consults the fixture, label, target geometry, DOM,
  pointer judge, task ID or reward. Screen identity checks can reject
  stale input but do not make clicking and observing atomic.

## Run design

The [ledger](browser-repoint.csv) contains 40 fresh layouts with four
independent attempts per layout. Each has eight shuffled labels and two
requested values. Half use checkboxes and half use two list boxes.
Each block contains one of each in alternating order. Rotate a balanced
four-arm order so each arm occupies each position five times per fixture.
Commit `5ffeb35` ran in an isolated checkout. The test pins the SHA-256
of the schedule drawn before inference. No trials were replaced. Smoke
checks on other seeds are excluded.

Mac mini, Node 22.23.1, Playwright 1.61.1, Chromium 149. Fresh headless
offline browser with an isolated 1920 × 1080 page per trial. Patched
MiniCPM-o 5.5, text request, one JPEG (quality 92, up to four slices)
per silent 1000 ms processing unit, lockstep without pacing. No microphone,
streaming video, AX, OCR, M4 or auxiliary decision model. Six posts maximum
including WAIT and termination. These are visual diagnostics and do not
measure voice latency, 10 FPS operation or upstream benchmark scores.

The judge reads the actual selected values after shutdown. Exact means
the two requested selections and nothing else, even when the model never
said DONE. Wrong DONE means a posted DONE with an incorrect final state.
First hit records the target of the first left press. The driver checks
that the browser saw a trusted event at the posted point. The three direct
starts are matched on that point, independently of whether their post-click
images changed. The ledger retains only the equality flag. No screenshots,
spoken input, coordinates or tool payloads are published.

## Transfer check

Recounted the paired [OSWorld pilot](https://github.com/lvyufeng/FlagDive-fork/blob/d2b38d42a72646454fccbe79311a57123efa21db/benchmarks/verified.md#paired-pilot-results)
at actor revision `377dbbe`. The [redacted counts](repoint-reach.csv)
join on trial ID. The audit checked status, steps, reward and presence of
input against the frozen ledger. Pair each post with its corresponding
stepped event (`post.step + 1`). Missing changes never count as unchanged.
Count initial refusals and no-call events at step zero, before any post.

| Track | No post | No actual input | First step CLICK | Eligible | Unchanged single clicks at any step |
| --- | ---: | ---: | ---: | ---: | ---: |
| Solo | 20/50 | 21/50 | 7/50 | 0/50 | 6/61 across 2 trials |
| Assisted | 20/50 | 20/50 | 8/50 | 0/50 | 0/13 |

This is retrospective coverage only. The eligibility test would have
fired in **zero of 100** attempts. Keep the two original errors, including
one before observation. The original strict results remain 0/50 and 1/50
with only 11 evaluator completions per track. A recovery limited to a
visually unchanged first click cannot address the 40 attempts that never
posted, or wrong clicks that changed the image. Prioritize the transition
from a missing or rejected first proposal to a fresh, validated decision.
Do not generalize the reset to operations with unknown side effects.

## Reproduction

Use the [pilot setup](verified.md) with the patched endpoint on local port
51284 and the SGLang 4B coordinate service on 51282 for assisted arms.
Set `PW` to the absolute path of the Playwright package with Chromium
installed. Run `npm ci` in a clean checkout. The current driver adds
surface revocation and stricter receipt checks after the frozen experiment.
For the original cohort use the driver at `5ffeb35` with a copy of the
CSV from this PR. Preserve failures and use a fresh output location.

```sh
node tests/repoint-scope.cjs "$PW"  # current driver, offline
export PW
python3 - <<'PY' > fresh.jsonl
import csv, os, subprocess
with open("benchmarks/browser-repoint.csv") as f:
    for row in csv.DictReader(f):
        mode = row["mode"]
        effect = "renew" if mode in ("reset", "on-demand") else "control"
        track = "owl4b" if mode in ("assisted", "on-demand") else "solo"
        subprocess.run(["node", "tests/browser-options.cjs", os.environ["PW"],
                        row["seed"], "grouped", "4", effect, track,
                        row["fixture"], "6", "none"], check=True, timeout=90)
PY
```
