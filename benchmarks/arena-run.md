# Running the isolated Arena actor

This is a research runner. A prepared lobby, a completed media stream and a
scored ladder are three separate outcomes. Read the [protocol](README.md) first.
The live desktop app is unaffected.

For the opt-in [private display experiment](display-capture.md), a
disposable Linux guest separates the video source from Chromium's main
thread. Protocol 5 remains the default. Keep the capture mode fixed for
a whole cohort.

## First uniform cohort

[Per-attempt counters and export digests](arena-uniform-01.csv) from
`1af243d`, before the guard changes. All 13 assignments used the same
patched MiniCPM-o 5.5 actor, Pi, GUI-Owl 4B for click coordinates only,
browser sound and pixels at 10 slots/s and 1,000 ms units. M4 and additional
decision models were disabled. Actor and declaration fingerprints each had
one distinct value across the 13 runs. A1 and B1 had prior live attempts.

**No overall or audio-visual score.** Eight detailed reports passed
independent format and arithmetic checks, including three zero scores.
The scorer rejected the incomplete set. All eight scores and all five
missing reports are retained. No retry filled a gap.

- B2 hit an RTC pacing stall. D2 drained 6,010 slots and reached the time
  budget without an export. E2 had a screenshot timeout and a closed data
  channel. E3 and E4 failed during connection setup before a model unit.
  The operator stopped after E2 and E3, checked the service and guest, then
  attempted only E4, the unstarted remainder. An HTTP health check passed
  before E4 but the WebSocket handshake still failed.
- Across 2,786 calls, there were 588 confirmed browser posts, 2,191 refusal
  events and zero new requests after local cutoff. The largest refusal
  categories were stale queued proposals (1,043), changed targets (499)
  and a full queue (358). A confirmed browser post only establishes
  delivery. Event counts do not measure successful decisions.
- On D2 a rejection loop kept the idle timer from firing. In a local
  trace replay, the fourth receipt of five in unit 133 confirmed repeated
  refusals. The last receipt cleared the outstanding work. A guard that
  checked only the decisive receipt missed that opportunity. The same-batch
  fix in `a115244` would allow a single new decision request at that point.
  This replay cannot establish whether the model would recover.

## Second uniform cohort

[All 13 attempts](arena-uniform-02.csv) used `09b24c3` with one actor
fingerprint and one tool fingerprint. Same patched service, locator, Pi,
viewport, 10 slots/s and 1,000 ms units as the first cohort. No M4 or extra
decision model. Every environment had already been attempted. The actor
changed in several ways, including finish checks, key translation and
input review. These runs precede the GuardRegistry adaptation. The
measurements cannot attribute a score change to any single component.

**No overall or audio-visual score.** Seven reports passed the detailed
checks, including four zeros. B3 and D1 exported two levels each and D2
exported one. All three set `complete=false`. C2 stopped at the browser scope
boundary, E2 hit the screenshot font timeout and E4 lost video. Those three
reports are missing. The operator held the next assignment between C2 and
D1 for an independent boot and capture check (79 s between assignments).
No active run was interrupted or replaced.

The audit counted 1,452 host requests. Delivery was confirmed for 1,260,
explicitly withheld for 187 and unknown for five. A cancelled local call
cannot stand in for a negative host acknowledgment, regardless of log order.
The C2 trace also includes three cleanup events after its terminal result.
No new input request followed cutoff. The five uncertain outcomes prevent a
claim that no in-flight input reached the browser. The broader refusal count
includes proposals discarded locally before reaching the host.

Of 1,260 confirmed posts, 956 had a visible change in the review interval,
218 had unchanged pixels and 86 had no conclusive observation. On B1,
120 of 138 posts had unchanged pixels. On B2, 186 of 211 had changed pixels.
Both scored zero. The independent judge remains necessary even when a
visible effect follows a confirmed input.

### Did the next input follow the acknowledgment?

[Pair audit](arena-ack.csv) uses adjacent confirmed browser posts from
the same trial. The two cohorts remain separate. The post-run reporter
joins each call ID to the local positive tool result and the server's
explicit receipt and consumption events. It uses event order to resolve
ties. A later send cannot convert a queued proposal into a fresh call.

| Frozen actor | Adjacent pairs | Next proposal before ACK | After ACK across interruptions | After ACK in continuous stream | Unconfirmed |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1af243d | 577 | 168 | 73 | 336 | 0 |
| 09b24c3 | 1,247 | 374 | 171 | 702 | 0 |

- The continuous column requires no transport gap, backpressure,
  cancellation or cutoff between the earlier proposal and the later post.
  Timing columns measure the interval from the local consumption notice
  to the next complete call in this column. The server can deliver them
  together. Milliseconds between these events cannot establish inference
  latency or causal use of feedback.
- In the second cohort, 654 of those 702 pairs had a distinct post-input
  image with a changed source digest, sampled and accepted within the
  second call's media horizon. Of those, 606 had a subsequent change as
  well. The earlier actor lacked the required capture boundary, so the
  two evidence fields are blank there.
- Separately, 53 of the 702 had a new source report arriving *after* the
  ACK and a non-held sample accepted within the next proposal's horizon.
  The changed image used in the prior check can predate the ACK. A capture
  report is timed locally and can include earlier guest activity.
- B2 scored zero despite 167 pairs with both changes. Independently
  checking a requested result is essential. These counts condition on
  two delivered inputs. They exclude single-post stalls and do not measure
  the probability of continuation or success. Keep all assignments in the
  trial ledger, including missing and incomplete reports.

### Did the actor get another decision unit?

The [continuation ledger](arena-continuation.csv) rechecks the same archived
attempts. No action was dispatched. Export hashes, task IDs, available
scores and input counts were checked against the original trial tables.
Keep these cohorts separate. A local call can arrive just after an ACK
in the same decoder unit. That delay is not a new inference time.

| Revision | Adjacent posts | After ACK without interruption | Same unit | Later unit | Later with new capture |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1af243d | 577 | 336 | 267 | 69 | 69 |
| 09b24c3 | 1247 | 702 | 649 | 53 | 53 |
| a115244 | 1269 | 734 | 660 | 74 | 74 |
| 353354d | 1337 | 850 | 802 | 48 | 48 |
| 019b894 | 1210 | 817 | 771 | 46 | 46 |

The last column requires a distinct source report and non-held frame
between acknowledgment and proposal, accepted within the proposal's
media horizon. A late frame report cannot fill that gap. The later-unit
P50 and P95 columns are conditional on a later call. The traces cannot
show whether the model reasoned about the new image or used a result.

Adjacent pairs exclude attempts with no second post. To include those,
start a second count at the last qualifying positive acknowledgment
in each decoder unit. Count a positive only after a confirmed input,
outgoing positive result, receipt and explicit consumption in the same
generation. For units with only qualifying negative acknowledgments,
use the last refusal. A mixed unit contributes once to the positive group.

| Revision | Result group | Units | First call in same unit | First call later | No call through three later units | Cut short | Any new call posted |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1af243d | Positive | 407 | 394 | 0 | 0 | 13 | 364 |
| 1af243d | Refused | 656 | 621 | 0 | 0 | 35 | 144 |
| 09b24c3 | Positive | 976 | 899 | 0 | 0 | 77 | 831 |
| 09b24c3 | Refused | 291 | 286 | 0 | 0 | 5 | 123 |
| a115244 | Positive | 934 | 896 | 1 | 0 | 37 | 847 |
| a115244 | Refused | 356 | 339 | 0 | 0 | 17 | 188 |
| 353354d | Positive | 1059 | 1004 | 0 | 2 | 53 | 987 |
| 353354d | Refused | 238 | 233 | 0 | 0 | 5 | 209 |
| 019b894 | Positive | 963 | 931 | 0 | 0 | 32 | 906 |
| 019b894 | Refused | 716 | 682 | 0 | 0 | 34 | 115 |

Windows cover the remainder of the receiving unit and up to three
subsequent units. A call here means a parsed proposal, including a
terminal proposal. A cutoff, cancellation, gap or short trace before
the observation window closes without a proposal is inconclusive.
The last column counts windows in which at least one new proposal
was eventually posted in the same generation. It excludes queued calls
made before the ACK. Windows can overlap. They are diagnostic counts,
not independent trials or proof of task success.

These recordings frequently show calls after a refusal. Investigate
which proposals were admissible and what effect they had before
attributing stalls to silence. Recompute with `arena_trace.py --run`
using the private attempt directories and the revisions above. The
reporter is never imported by the actor.

## Third uniform cohort

[All 13 attempts at a115244](arena-uniform-03.csv) used one actor
fingerprint and one tool fingerprint. Same patched MiniCPM-o 5.5, GUI-Owl
4B only for click coordinates, Pi, 10 slots/s and 1,000 ms units. No M4
or additional decision models. This was a repeat on previously seen
environments. The run predates the font change, the subsequent action and
finish checks, and the source-side input deadline. It does not validate them.

**No overall or audio-visual score.** Ten complete reports passed the
independent checks, including six zeros. All three audio-visual reports
scored zero individually. The scorer rejected the incomplete set.

| Missing report | Observed stopping point |
| --- | --- |
| D2 | Move delivered, dependent click withheld. Both receipts consumed. A cancelled response was followed by a model finish. The actor stopped at 118 s. No report by 605 s. |
| E2 | Screenshot timeout at 1,200 ms. The RTC channel closed after 26 of 34 submitted slots were accepted. |
| E4 | Receiver reported stalled video. 40 of 48 submitted slots were accepted. |

The service accepted 16,316 of 16,332 submitted image slots, including
1,644 held slots. Eleven streams drained. The client logged 3,036 tool
proposals and 3,030 consumed receipts. Of 1,508 host requests, 1,282 were
posted and 226 were explicitly withheld. No request followed local cutoff.
One input was already posted in a unit with a conflicting finish. Across
1,269 adjacent delivered pairs, 382 next proposals preceded receipt,
153 crossed an interruption and 734 followed receipt without an intervening
break. In just 74 of the latter pairs the next proposal's view included a
capture made after that receipt. None of these counts measures task success.

## Fourth uniform cohort

[All 13 attempts at 353354d](arena-uniform-04b.csv) used one configuration
with the patched MiniCPM-o 5.5 service, Pi, GUI-Owl 4B click localization,
10 video slots/s and one-second units. These environments had been seen
before. No alternative decision model ran. The initial staging directory
was superseded before launch. Only the closed run is counted here.

**No overall or audio-visual score.** Nine exports passed validation, down
from ten in the previous cohort. The scorer rejected the incomplete set.
B1, B2 and B3 each scored zero. The other validated reports were A1 (0),
A2 (108), C1 (163), D1 (0), E1 (29) and E3 (0). For comparison, A1 and
E3 lost earlier positive scores while A2 and C1 improved. No missing score
is imputed or carried forward from another run.

| Missing | Observed failure |
| --- | --- |
| C2 | The operator's original-page or single-page assertion failed. The host exited at 80 s without a report. |
| D2 | Input stopped on model finish at 118 s. The media drained. Waiting for settlement ended without a report at 606 s. |
| E2, E4 | The receiver reported stalled video and the data channel closed. The operator also exhausted the 300 ms screenshot attempt and its remaining 896 ms retry. Logs cannot isolate a renderer, host or network cause. |

Ten streams drained. The service accepted 16,377 of 16,394 submitted slots.
The receiver marked 2,480 held slots. Of 3,239 tool proposals, 3,230 had
consumed receipts. Of 1,587 host requests, 1,350 were posted and 237
withheld. No posts conflicted with a finish, no unconfirmed deliveries
remained and no requests followed local cutoff. These counters concern
delivery only. In B1, 119 of 141 posted inputs showed no visible change.
No task-specific prompting, action policy or recovery rule was applied.

## Fifth uniform cohort

[All 13 assignments](arena-uniform-05.csv) ran once with the frozen
`019b894` controller, patched MiniCPM-o 5.5, 1,000 ms units, 10 video
slots/s and browser sound. GUI-Owl 4B could supply a point for a click.
Pi was the sole dispatcher. No AX, additional decision model, microphone,
prompt substitution or retry. The operator audit and a separate read
of the saved traces and exports agreed.

**No overall or audio-visual score.** Ten exports validated, including
five zero scores. Eleven streams drained. Missing reports remain missing.

| Assignment | Observed outcome |
| --- | --- |
| D2 | The model requested finish after 12 inputs. All 251 calls received applied receipts. The browser still had no report at the end of the wait. Only three of the 119 proposed clicks posted. The operator rejected 95 for a changed target. |
| E2 | The image channel closed after 34 accepted slots. The browser also timed out on a screenshot retry. Four of six calls had applied receipts. |
| E4 | The receiver reported a video stall and the channel closed after 46 accepted slots. There is no proof that the same component caused both interruptions. |

Across 19,516 submitted slots, 19,500 were accepted, including 2,862
held slots. There were 4,882 applied results for 4,887 parsed calls and
1,223 confirmed posts for 1,408 host requests. No confirmed input conflicted
with a finish. No posting outcome was unknown and no request followed
cutoff. The C2 session alone contained 1,467 finish calls in 327 units
containing multiple finishes and no other proposal. The longest such
streak was 97 units. A proposal after a refusal may itself be another
completion claim. Only 115 of 716 refusal-only windows contained a new
proposal that posted. No later changes to completion feedback or image
transfer were active in this run.

## Setup

Use an isolated Linux guest with a disposable account named `fdtrial`. The
reference setup has Chromium, Python 3.13 with PyAV (libx264), Pillow, PulseAudio
and parec. Use `python3 -m venv --system-site-packages ~/goal1/pw` in that account,
then `~/goal1/pw/bin/python -m pip install playwright==1.61.0`. Copy
`benchmarks/{host,arena}.py` to its `~/goal1/`. In that directory extract
`git archive 55382bfa4b0734debf00c2dde039a44ac342f878 skydive-arena` from the
upstream checkout. The launcher checks the entire asset tree hash. The sandboxed
browser uses a fresh offline context. Audio comes from a dedicated virtual sink
and its monitor. No microphone, user's browser, GPU credentials or application
automation permission is needed.

Set FD_GUEST to the absolute path of a pinned SSH launcher for this guest,
as in the [X11 lab](../scripts/x11/README.md). It must accept one command and
preserve stdin and stdout. The launcher invokes `sudo -n -Hu fdtrial`. Use only
in a controlled test environment. No model argument is interpolated in a shell.
The Mac requires the existing Node and RTC setup. Install a **separate** copy of
[peer.py](../FlagDive/rtc/peer.py) as `peer-arena-v3.py` alongside the other
Octopus receivers. Keep its hash with the raw run. Verify the local loopback
GUI-Owl 4B SGLang forward before using the optional
[coordinate track](../scripts/x11/owl/README.md).

## Run

From the repository root use one new directory per attempt.

```sh
node benchmarks/run.cjs B1 experiments/runs/arena-001 upstream 600 solo
node benchmarks/run.cjs B1 experiments/runs/arena-002 patched 600 solo
node benchmarks/run.cjs B1 experiments/runs/arena-003 patched 600 owl4b
```

Press Ctrl-C or create `stop` in the trial directory to cancel. The time limit
is a ceiling in seconds. A shorter probe is ineligible for direct comparison
with a full ladder. Keep raw events and exports private.

### A single attempt per environment

Use a clean checkout and an isolated guest as above. Redirect the lobby
preflight to a private file. It opens all 13 original lobbies offline,
without starting any tasks. The operator uses those prompt digests for
post-run checks only. They do not select a policy or generate model input.

```sh
python3 -B benchmarks/arena.py --preflight "$MINISKYDIVE" > "$LAB/prompts.tsv"
node benchmarks/run.cjs --profile patched owl4b
python3 -B benchmarks/arena_batch.py "$LAB/run-01" --prompts "$LAB/prompts.tsv" --service patched --track owl4b
python3 -B benchmarks/arena_batch.py "$LAB/run-01" --audit
```

The profile command has no guest or inference side effects. Choose
`upstream` or `patched` explicitly and use `solo` for unassisted pointing.
For a display trial, follow the [isolated display setup](display-capture.md)
and export `FD_BROWSER_CAPTURE=display` before profiling and launching.
During initialization the controller checks actual Pi declarations against
the selected track before opening the guest. The batch checks the recorded
declaration digest against preflight and checks every unit index and
start time. Plans predating capture selection lack the independent
declaration check. Keep legacy results separate.

Each new directory has one service, track and actor fingerprint. The
fingerprint now covers the locator client when used, the dependency lock,
the gateway and duplex helpers, and the lobby implementation. Record
remote service and environment versions separately. The operator runs
the fixed registry order with a 600 second ceiling per attempt.
There is no automatic retry or resume. Creating `stop` at the run root
or inside the current attempt cancels the run. Preserve interrupted runs.

Keep the console, events and downloads private. The offline audit
compares each attempt with the plan, validates detailed reports and
checks the media clock and actuator dispositions. A missing report,
incomplete media drain, unknown input result, conflicting post or late
request withholds both aggregate scores. A corrupt log or changed
profile aborts the batch. An exit code of zero requires a complete
cohort. Audit source provenance and permissions separately before
making any comparison. Output from `arena.py --score` alone checks
report arithmetic without the operational evidence.

### Live capture prerequisite

Since operator protocol 3 the same monotonic clock measures screenshot readiness
and PCM reads. The host sequences 20 ms chunks starting at the listen gate.
The client records the first read completion per 100 ms video slot and
rejects a discontinuous packet sequence. The offline reporter joins each
received slot to its actual source serial, including reused captures.
Positive `read_minus_image` means an older screenshot relative to the first
read in that slot. Both are local completion timestamps. They exclude device
latency and cannot reveal when a sound was rendered or understood. Older
traces leave these timings blank. No clock data is sent to the model.

Use `PYTHONPATH=. python3 tests/rtc_sync.py` with the RTC dependencies to
calibrate the two media paths without a guest or inference. Two loopback
peers exchange H.264 flashes and ordered PCM test pulses. A local sink
checks JPEG brightness against the reported capture identity and checks
every PCM byte and the negotiated sequence format. No speaker, microphone,
external ICE service, or cloud model is used. In a Mac run of the standard
and patched message formats, six 6-second streams delivered 1,800/1,800
packets and 360/360 samples with no held frames. For both formats a 0, 20,
or 120 ms shift of the test's audio and sampling clock relative to video
gave a respective image onset offset of +100, 0, or −100 ms on all six
pulses per stream. This measures sample phase at 10 Hz. The experiment
does not add latency to the live client or establish end-to-end sync.

For the upstream half of the path, run
`PYTHONPATH=. python3 tests/browser_sound.py` as the dedicated Linux
operator with the same browser, PyAV and PulseAudio dependencies. The
offline page emits six simultaneous flashes and calibration pulses through
the private null sink. The check measures first decoded bright screenshot
versus first monitor read above threshold. Capture rate and audio buffer
phase limit the timing resolution. It exercises neither the gateway nor
the model. Do not run concurrently with a scored assignment.
In one isolated Linux pass all six flashes and six pulses were detected
across 72 captures and 320 PCM packets. Flash minus tone was 34.9, 24.5,
24.0, 22.5, 47.6 and 56.8 ms (median 29.7 ms). These values do not
justify a fixed offset in the actor.

The isolated operator uses Playwright 1.61.0's internal
[font wait switch](https://github.com/microsoft/playwright/blob/v1.61.0/packages/playwright-core/src/server/screenshotter.ts#L259-L263)
only when starting its private driver. Capture the current viewport, including
the caret and fallback fonts, without waiting for all web fonts to resolve.
The same setting applies to every page. Do not replace a
running operator or pool results with a different capture version.

Before upgrading Playwright run `PYTHONPATH=. python3 tests/browser_capture.py`
with Chromium, Playwright and PyAV installed. The isolated test holds a local
font request open and checks both the stock screenshot timeout and a moving,
editable viewport. In five Mac runs the stock call timed out 5/5 times. All
200 live frames decoded, with 40 distinct images per run and 20/20 keystrokes
read back. Per-run P95 capture plus encode and local decode was 27–38 ms.
These figures exclude the guest, relay, WebRTC and inference. The original
failure log ended in a font wait. Other renderer stalls remain possible.

Protocol 4 also checks age when the browser is ready to commit input.
The command carries the source serial at proposal admission, even when
a queued action resumes on an identical later image. The operator
uses local capture start times, including screenshot, encoding and queue
delay. Inputs expire at 600 ms. Only a click whose original digest and
local target were independently rechecked has the existing 1,200 ms locator
budget. Missing observations or a latest capture at least 300 ms old
withhold input in both cases. A slow capture or a 300 ms
gap breaks the history, even if subsequent pixels match. The controller
retires the queue on expiry. Only an owned release bypasses this check.
This guard concerns the proposal view. It cannot prove that the model based
its decision on the same image.

A screenshot timeout at 300 ms permits one more read within the original
1,200 ms budget. No input is replayed. In a separate offline Mac Chromium
run of the capture check, 12 renderer stalls of 370–500 ms each triggered
a second screenshot. All 12 stale key presses were withheld before and
after a new frame, and 12 independently submitted fresh keys were read
back. This does not measure recovery through the RTC receiver or inference.

### Browser drag and capture

The synchronous input driver cannot take a screenshot during a mouse move.
In the second cohort, request to posted P50/P95 for 89 confirmed drags
was 400/745 ms. A video gap warning occurred between the request and
100 ms after posting in 70 of those 89 intervals. The corresponding count
for keys was 1/846. This association includes guest scheduling, transport and
browser rendering. It does not establish the cause of each gap.

The new operator validates both endpoints before mouse-down and uses four
equal segments instead of twelve for every straight drag. There are fewer
intermediate events, which can affect controls that track the entire path.
The old and new operators have different hashes. Neither frozen comparison
actor used the new driver.

Run `PYTHONPATH=. python3 tests/browser_drag.py` with the capture dependencies.
Use `--system` for the Linux operator's sandboxed system Chromium.
On a Mac, both drivers completed 20/20 HTML drops, 20/20 slider changes and
20/20 pointer strokes each. The paired test alternated order and checked
position, input events, straight paths and 240 decoded frames. P50/P95
input latency went from 149.8/200.6 ms to 41.3/72.6 ms. Including the next
capture, encode and local decode, it went from 179.9/239.4 ms to 68.0/108.9 ms.
HTML drops alone showed little change. Neither driver crossed 300 ms on
this fixture. Linux RTC recovery, model decisions and task scores still need
separate measurement.

On the isolated Linux guest, system Chromium verified 20/20 in each of the
same three categories for each driver. Across 60 per driver, P50/P95 input
time went from 215.3/222.2 to 82.5/87.7 ms, and input through local decode
from 265.0/273.1 to 133.1/143.1 ms. No interval exceeded 300 ms. These
calibrations used the protocol 3 capture code before the source deadline
change and did not involve model decisions.

### Actor and media policies

- Standard and patched endpoints are selected explicitly. No fallback across
  hosts. On the standard profile the task is included verbatim in the
  declaration descriptions in order, within the 512-byte budget for
  each. All parts must be echoed in the session update. The patched
  profile uses a single user message before audio, requests non-spoken action
  slots through the ceiling, and verifies the grant. These delivery modes
  differ. Report incompatibilities and do not attribute all differences to
  decoding.
- The guest supplies the upstream agent prompt and real-time 1280×800 pixels.
  Playwright captures the offline viewport as JPEG. PyAV encodes H.264.
  Octopus samples WebRTC at 10 Hz for one-second units. The patched profile
  preserves 1280×800. The tested upstream deployment rejects 1280×800 JPEG
  and accepts 1024×640. Its explicit profile therefore scales the image to
  1024×640 after RTC reception. Report this as a different input condition.
  The gateway bounds each JPEG for the 1 MiB input limit. PCM16 is sent in 20 ms
  packets. The game clock keeps running during inference. A repeated slot
  counts as held even if its contents would be identical. Distinct frames,
  elapsed FPS and model decisions are different metrics.
- The model chooses all inputs, including Start. The runner offers clicks,
  moves, straight drags, individual keys, short text, a bounded hold,
  release and finish. Chorded holds remain unsupported. No privileged element or answer
  metadata enters the actor. In the assisted track, only click localization
  uses GUI-Owl on a cached screenshot matching the sampled digest. It never
  returns a plan. The action is refused on a changed view.
- Pi serializes inputs. One dependent proposal may wait at most 500 ms for
  another frame of the same scene. An explicit release may end the driver's
  current input lease across frame changes within that epoch. Inspired by
  [MiniSkydive's fresh post-action capture](https://github.com/MiG-NJU/MiniSkydive/blob/55382bfa4b0734debf00c2dde039a44ac342f878/src/skydive_agent/agent/runtime.py#L494-L527),
  the controller takes the last source serial at the driver's posted event.
  Only later captures count toward the review. A changed view can be reported
  on the first such frame. An unchanged view requires two distinct captures.
  A timeout leaves the effect unknown. Finish after a write requires the
  slot that resolved the comparison to be in the proposing unit or earlier
  and accepted by the service when the call arrived. Late acknowledgments
  cannot authorize a deferred finish. A screen change does not prove success. An unchanged
  screen limits repeated identical inputs. There is one idle reminder and
  one retry request after a refusal. The latter also covers continuous
  rejected proposals that prevent an idle timeout. The existing
  [Freefall comparison](../third_party/desktop-feedback/stream.cjs) detects
  identical or alternating refusals across distinct receipt units. Only
  known unposted actions qualify. A dispatch, generation change or video
  gap clears the evidence. A request needs a fresh frame, an idle writer,
  explicit consumed receipts and a negotiated text channel. It cannot
  authorize input or replay the prior action or audio.
- Tool receipts can arrive before other proposals in the same decoder
  unit. In the first eight closed attempts at `a115244`, all 2,359 consumed
  receipts matched the following unit boundary. All three cycle requests
  were followed by a proposal **in that same unit**, just 0–1 ms later.
  Such a proposal cannot establish recovery in response to that request.
  The actor now waits for the matching unit boundary before sending a
  separate request. If the model keeps proposing inputs, a fresh refusal
  of the same action and cause can instead carry `review: "check_goal"`.
  It must match the confirmed cycle within four units. The new refusal
  does not itself contribute to the cycle until consumed. Both paths
  spend the same single retry allowance. A blocked or uncertain delivery
  cannot trigger a replay. `decision.review` marks an annotated refusal,
  not a new decision. Check the corresponding `tool.applied` and subsequent
  units before interpreting any response.
- [Guard resolution](../third_party/desktop-feedback/README.md#guard-resolution)
  runs on local lifecycle facts only. A new request also requires a sampled
  post-input image inside a completed model unit when a previous write exists.
  A refused proposal cannot spend a new generation's retry budget. Permission
  is rechecked after waiting for coordinates. An unknown outcome never
  authorizes an automatic repeat. On video loss, backpressure or response
  cancellation, the actor records the last capture serial. The next proposal
  must have a newer accepted image in its own media horizon. A late proposal
  cannot borrow a frame sampled for a future unit. The same check applies
  to reminders. An owned release remains possible after transport recovery.
  On a service with explicit feedback, a standalone model finish following
  a consumed negative input receipt can use the remaining retry
  allowance. If an inline advisory already spent it, one terminal check
  is still possible after the service explicitly consumed the advisory,
  a later unit proposed another input that was denied and a still later
  unit consumed that refusal. Both unit receipts must match the local
  clock. A successful post or a change of generation clears this extra
  evidence. This exception never renews the action retry allowance.
  The actor reports `verify_after_rejected_input` and requires
  a later capture inside the next decision's media horizon. Unchanged pixels
  are acceptable. There is no forced alternative or automatic retry of the
  input. When only the model response ends within the same live task, the
  consumed fact can survive for this check. Pending receipts, retry requests
  and old actions do not transfer. A video gap invalidates the check.
  User stop, session abort and operator cutoff bypass this check.
  Even a confirmed finish is a claim. Independent export checks still apply.
  A repeated confirmed action can also deserve a review when unrelated
  screen content keeps changing. After the same physical input has had
  four changed-screen receipts consumed in distinct units, the next
  identical changed-screen result may carry `review: "check_goal"`.
  This uses the existing idle reminder allowance. It adds no action,
  rejection, extra message or model call. It requires the negotiated
  feedback channel. The same budget covers periodic actions on animated
  screens. Three successive blocks of two, three or four inputs must
  match using the existing Freefall comparison. The newly confirmed
  input must also match the start of the next block. A media interruption,
  an inconclusive or unchanged review, a missing or mismatched receipt,
  or a gap over four units clears the evidence. Only the latest twelve
  command digests and their unit numbers, plus one pending digest and
  receipt ID, are needed. An advisory does not establish that the task
  has stalled. Deliberate repetitive work can produce the same pattern.
  On static screens, compare a hash of the view and its epoch instead of
  the action. Four consumed results on the same unchanged view can add
  `no_visible_progress_reassess` to the next unchanged receipt. This
  shares the same one-shot budget. A changed image, unknown effect,
  missing confirmation or generation reset breaks this sequence.
  To exercise the same Pi gate offline, run
  `node tests/guard-navigation.cjs /absolute/path/to/playwright` with the
  Playwright JS module directory. This checks a two-tab switch and return
  with identical final pixels, without running a decision model. An
  independent range control also verifies that twelve intentional identical
  key presses all advance the slider with one advisory on the fifth post.
  Twelve intentional alternating key presses also reached their expected
  positions with a single advisory on the seventh post.
  Ten distinct pointer moves over blank content all reached Chromium,
  with a single advisory on the fifth post despite unchanged screenshots.
  At the limit the control remains unchanged for two posts. The next nine
  repeats are refused, one annotated. A new direction still works. The
  test simulates acknowledgment timing and reads actual browser state.
  The same offline check interrupts 20 passive observations immediately
  after issuing a screenshot request on a real Chromium page. On the Mac,
  all 20 promises rejected before scheduling a second read. The slider
  value stayed unchanged. [Local timings](browser-wait-abort.csv) from
  AbortController.abort to rejection had a median of 0.060 ms and a
  nearest-rank P95 of 0.343 ms. The capture itself can finish later.
  These are repeated checks on one page, without speech, inference,
  network transport, playback or an in-flight desktop write. They cannot
  establish the end-to-end interruption target.
- [Offline cycle replay](action-cycles.csv) uses only historical events
  through the first terminal result. To reproduce, run
  `node tests/replay-reviews.cjs path/to/events.jsonl` on each private
  trace for the cycle-only column. Add `--views` before the paths for
  the full candidate, including capture identifiers and the latest
  delivered frame. For the reference, copy only the script to a checkout of
  `3226871`. The replay respects earlier idle reminders and resets. It
  assumes the feedback channel is enabled and never sends a receipt or
  executes a command. Ordinals follow sorted directory names in each
  cohort. Blank fields mean no advisory. Times are relative to runner start.
  Among five earlier coordinate-assisted cohorts of 13 attempts each,
  the reference and candidate would both flag 11 traces. The candidate
  alone would flag nine more (1, 1, 0, 4 and 3 by cohort). These are
  repeated environments across different controller versions. Keep the
  counts separate from strict scores and from live model outcomes.
  Neither version of the new check has a live model result. No further
  advisories appeared on those 65 traces with the static check enabled.
  A separate frozen solo trace had 479 posted inputs with 479 changed
  observations and no exported result. The candidate would annotate
  post 20 at 33,624 ms. The reference would issue no such advisory.
  A second solo trace had 696 posts and only one changed observation.
  Both the reference and cycle-only check stayed silent. The static
  check would annotate post 10 at 15,741 ms. These two traces motivated
  the changes. Neither produced an export. Replay cannot measure recovery or
  determine whether a repeated action was intentional.
- A repeated refusal can spend the single recovery advisory while a
  duplicate is already waiting for Pi. If both the tool name and the
  arguments match that queued proposal, the guard now skips **one**
  opportunity. Receipts are still sent immediately. The next refusal
  must qualify independently. A successful post clears the series.
  Nothing moves between receipts, and no extra call or message is sent.
  Later proposals are unknowable, so this cannot guarantee the last slot.
  The permitted deferral can also leave the advisory unused.

  Replay with `node tests/replay-reviews.cjs --denials path/to/events.jsonl`.
  The output compares the logged advisory with the first eligible
  refusal under the new queue check. It reports elapsed milliseconds
  and the number of later results consumed in that same server unit.
  The replay uses the recorded ledger and cannot simulate changed
  actions or preflight decisions. Of the six traces with negative
  reviews available for this diagnosis, five earlier assisted traces
  kept the same receipt position. One frozen solo trace moved from two
  subsequent results to zero within the same millisecond. The actual
  actor in that trace had 1,418 consumed results but just five confirmed
  posts and no visible change after those posts. The 1,404 refusals
  after the advisory are retained. Deferring on **any** backlog in a
  preliminary replay delayed eligibility by about 56 seconds on one
  assisted trace. That variant is excluded. No live benefit is established.

### After an acknowledged refusal

The default `FD_LIVE_RECOVERY=inline` puts one review in a negative
tool result. The optional `boundary` mode uses the existing one-shot
`rtc.retry` system request instead. The actor hash includes the mode.
Both require negotiated feedback and text injection. No new tool, model,
or task-specific prompt is involved.

At a matching consumed refusal cycle's unit boundary, pending ACKs normally
block a retry. In boundary mode a pending result is exempt only if it
was sent or received, the action was definitively refused and its digest
matches the repeating cycle. A changed strategy, pending delivery,
unresolved proposal, running writer or missing fresh view still blocks
the request. The ledger still requires the actual ACKs. No inputs are
replayed. A session may end without an eligible boundary.

Use `node tests/replay-reviews.cjs --recovery path/to/events.jsonl` on
closed traces. The fields are zero-based unit indices for the actual
advisory, its explicit consumption, the first matching blocked boundary
and the extra terminal review candidate. Null means no matching evidence.
This replay cannot reconstruct async writer state or predict a new action.

The first eight closed solo display trials on frozen actor `960b080`
had no export. Five contained an inline refusal advisory. The table counts
all input rejections and posts strictly after that ACK in event order.
The same unit can contain proposals already generated before the ACK.

| Trial | Inline | Applied | Later refusals | Later posts | Boundary candidate | Terminal candidate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| B1 | 5 | 6 | 1404 | 0 | 6 | — |
| B2 | 4 | 5 | 1407 | 0 | 5 | — |
| C1 | 4 | 5 | 1407 | 0 | 7 | — |
| C2 | 5 | 6 | 208 | 0 | — | 107 |
| D1 | 11 | 12 | 1056 | 0 | 12 | — |

C2 closed its media session at 118.2 s. The operator waited for a report
until 606.9 s. That wait is outside model decision time. Across five
earlier archives (13 traces each), 47 had a report file, but only two
of those also had both the inline cue and a posted finish. Neither
triggered the extra terminal check. Three report-bearing traces had a
boundary candidate. These are different actor revisions. The small
overlap cannot rule out regressions.

The offline Chromium slider test in `tests/guard-navigation.cjs` runs
the two signal paths against the same real effects with simulated receipt
timing. Nine repetitions were refused at the limit. A single boundary
request was eligible at attempt six. The inline path challenged one
later finish and the scripted change of direction worked. This diagnostic
cannot establish live recovery or score improvement.

### Negative control for long periods of unchanged pixels

The short guard remembers six actions. Interleaving several different
commands can evade it. The optional `FD_LIVE_REPEAT_GUARD=1` controller
profile requires at least 12 unchanged, reviewed posts and at least four
occurrences of the proposed command in the last 32. The history holds
hashes only. An observed screen or epoch change, revocation, transport
gap or inconclusive review clears that additional evidence. Owned release
remains available. The controller hash binds this setting. Use one setting
for a whole cohort, and retain the default (off) for ordinary use.

Run `node tests/replay-reviews.cjs --sustained path/to/events.jsonl` on
closed live traces. This compares the recorded admissions with the short
and extended guards and stops comparing at the first additional veto.
On the same five assisted cohorts above, 0/65 traces had a new veto.
On the first five frozen solo traces, two did. Eligibility first differed
after 30 posts at 32,366 ms and after 20 posts at 18,597 ms. The latter
trace had 1,197 confirmed deliveries with no confirmed visual change.
The traces motivated this experiment. They cannot establish the number
of future posts avoided or whether any refusals were justified.

The offline `tests/guard-navigation.cjs` control uses the same sequence
of 36 intentional keyboard presses with a real Chromium event handler,
either displaying or hiding a counter. The judge reads the counter after
input ends. The short guard delivered 36/36 in both cases. The extended
guard delivered 36/36 with visible updates but only 24/36 with hidden
updates. **All 12 extra refusals in that control were false positives.**
The longer history is experimental. Screens alone can miss real progress.
- The operator watches only for the final log download control. Its appearance
  irrevocably blocks browser inputs. No score or hint is sent to the actor.
  A model finish must stand alone in its native unit, with prior tool results
  settled when the service provides receipts. Subsequent calls in a mixed
  batch cannot execute after its finish proposal. A mixed finish also
  invalidates unsubmitted actions from that unit, even if a locator returns
  after the unit closes. The guard preserves input already sent and permits
  an owned release. It does not hold up an ordinary first input.
  Operator stop never waits for this check. A lost host with an input in
  flight leaves delivery unknown. The client retires the queue and waits
  for Pi cleanup before logging the terminal result. The audit counts
  unresolved requests and trailing events separately, including older traces
  where a late cancellation was logged as a refusal after the result.
  Every confirmed post has one of three observation outcomes in the trace
  audit. Pixels changed, remained the same, or the review was inconclusive
  or interrupted. These counts describe visual observations only. Uncertain
  delivery stays outside this denominator.
  After an accepted finish the operator can
  wait for autonomous game settlement up to the original time limit without
  streaming, calling the model or taking any more game actions.
  The client drains through the next complete media unit. The operator can
  export only after action revocation. Verify the detailed JSON separately,
  check `closed`, `session.done`, the browser role, audio and clock in
  `events.jsonl`. A failed drain or missing log must be reported even when
  one of them succeeded. An operator cutoff is not model-initiated completion.

### Which frame supports a finish?

Run `node tests/finish-coverage.cjs path/to/events.jsonl ...` on private
RTC traces with source serials. The replay checks the original first
slot and change flag against fresh captures, then counts comparisons
that needed a second capture. A later slot may cross a unit boundary.
The columns `first_only` and `submitted_first_only` count proposals and
submitted finishes where the first slot was covered but the resolving
slot was not, using the acceptance count at proposal time. This test
isolates only that condition. It does not infer task success or what
the model understood, or replay later changes to the policy.

In [the fourth cohort replay](arena-finish-coverage.csv), rows 1–13 are
in alphabetical order by environment ID, A1 through E4. All 1350 prior observations
matched. Of those, 254 used the second capture and 17 crossed a unit
boundary. None of the 139 finish proposals or four submitted finishes
met the first-only condition. The fix has deterministic regression tests
for split units and late image acknowledgments. No historical score is
revised and a live score effect remains unverified.

## Interpreting delivery counters

Run `python3 benchmarks/arena_trace.py --run LABEL COMMIT DIRECTORY` on
finished attempts. Reuse `--run` to include multiple rows. The audit separates
missing reports, incomplete downloads and validated detailed scores. Missing
and incomplete reports have blank scores and disqualify the aggregate.
If the event log records an export but its file is absent, the audit fails.
`conflicting_requests` counts earlier actions in a mixed native unit submitted
after its finish proposal. `conflicting_posts` counts the subset acknowledged
by the browser. An owned button or key release is excluded.
The measurement window starts at the
first sampled capture and ends at the last one. Pre-roll and drain cannot
inflate the source span. Count the inclusive source and receiver ID ranges
and the distinct capture IDs actually sampled. Two new captures of a static
image still have separate IDs.

- `source_hz` measures capture completions using the sender clock.
  `capture_p50_ms` and `capture_p95_ms` cover the whole request including
  host capture, encoding and relay. These durations include pre-roll and drain.
- `source_shortfall` is the positive difference between slots and the source
  span. This lower bound on repeated slots assumes every source frame could
  have been sampled. Sender frames missing from the receiver count and
  receiver frames skipped at sampling are separate differences.
- `distinct_hz` divides distinct sampled IDs by slot duration. Inspect
  `accepted`, `units` and `media_drained` separately, especially for failures.
  This rate cannot establish model perception or action frequency.
- `rtc.stall` records clock skew and the oldest outstanding slot age at
  failure, with separate clock and queue flags. The time limits are unchanged.

### Browser read intervals

Add `--intervals` to the trace command to group adjacent browser image
completions by acknowledged input. This view includes all source reads,
including startup and drain, for each attempt. It uses the browser host's
monotonic timestamps. A post marked `through = n` belongs between source
images n and n+1. Consecutive posts in one interval count once under
`multiple`. Unconfirmed requests never count as posts. A post after the
last available image has no measurable duration and appears under `open`.

The [fourth cohort audit](arena-source-intervals.csv) covers all 13 runs,
including the four without a validated score. Of 14,096 complete intervals,
137 lasted at least 300 ms. Those comprised 131/178 drag intervals, 3/28
click intervals, 1/792 key intervals and 2/12,747 intervals without a
confirmed post. The final click in E2 lacks a following image. The timing
table omits coordinates and key contents.

All 131 slow drag intervals came from A2 (131/147, median 411.023 ms over
all 147). Neither C2 (0/27) nor D2 (0/4) showed that pattern. The browser
serializes input and screenshots. The elapsed time includes work such as
rendering and waiting for a frame request. It cannot isolate input cost or
network delay. The audit runs after shutdown and changes no task policy.

### Offline renderer load control

For the synchronous baseline, run `PYTHONPATH=. python3 tests/browser_pressure.py`
from c0f1c2a with Playwright
1.61.0, Chromium and PyAV 19.1.0. This Mac control uses the synchronous
browser host, its input lease, the same four-step drag and the image
encoder. It requires no live service, RTC link, guest or benchmark asset.
Two blocks reverse the load order. Each matches the same shuffled idle,
click and drag sequence across two fresh pages. A small canvas animation
adds either zero or 50 ms of work per animation frame. The loop targets
10 Hz. The page verifies the actual pointer down and up positions.

[All 120 intervals](browser-pressure.csv) use the same browser host clock.
Post time measures the local input dispatch until it returns. Image
intervals include scheduling and browser work between consecutive JPEG
completions. Percentiles use the median and nearest-rank P95.

| Extra work / frame | Input | Median post ms | Image P50 / P95 ms | At least 300 ms |
| --- | --- | ---: | ---: | ---: |
| 0 ms | Idle | — | 105.3 / 118.5 | 0/20 |
| 0 ms | Click | 1.3 | 93.5 / 124.7 | 0/20 |
| 0 ms | Drag | 68.1 | 102.3 / 113.6 | 0/20 |
| 50 ms | Idle | — | 251.3 / 252.9 | 0/20 |
| 50 ms | Click | 49.1 | 301.7 / 305.2 | 17/20 |
| 50 ms | Drag | 738.3 | 978.6 / 1015.8 | 20/20 |

All actions reached the expected endpoints. The 300 ms threshold marks
a slow interval, not a failed action. Local renderer load alone can
produce long gaps in this synchronous driver. The effect size may differ
on a Linux guest. The control cannot explain individual RTC failures.

### Video during input

Protocol 5 uses Playwright's Chromium screencast on the same browser
thread. The RTC sender still requests 10 frames per second. Only a pending
read can take a JPEG. During a gesture the operator rejects old, duplicate,
future and out-of-scope callbacks. An intermediate image cannot authorize
new input. The host records its last emitted serial on the post receipt
and the client checks this boundary before admitting later frames for
effect review. A new read requires a browser timestamp beyond its start
or a fresh screenshot for a quiet surface. The screenshot retry shares the
original deadline. A newer image never renews a queued input's lease.

Drags keep all four waypoints. The browser checks for release, end, loss
of the controller or a change of page between moves. After a partial
gesture it releases the button, reports interruption and stops the run
with an unknown input result. A blocking browser call can still delay a
stop. No pending gesture is replayed. Keep protocol 5 and its operator
hash together on the client and guest.

Run `PYTHONPATH=. python3 tests/browser_pipe.py` for a real Chromium page,
an OS pipe, image decoding and a stop during the first segment. Run
`PYTHONPATH=. python3 tests/browser_pressure.py` for the matched load
test. Both use a generated offline page. The pressure test uses a local
request clock, decodes the encoded images, checks pointer endpoints and
records the **longest** interval from the last pre-input image through
the first post-input read. In the baseline there was just one interval.

The [two repeated passes](browser-stream.csv) use the same order, positions
and load blocks as the earlier control. These are repeated measurements
on the Mac, not independent tasks. The first pass preceded the explicit
post-serial check on the wire. The second used the final capture code.
The pressure clock tests capture directly. The pipe test separately checks
the operator protocol.

| 50 ms renderer load, 20 drags per pass | Longest image gap P50 / P95 ms | Gaps ≥ 300 ms, by drag | Median dispatch ms | Intermediate frames |
| --- | ---: | ---: | ---: | ---: |
| Synchronous | 978.6 / 1015.8 | 20/20 | 738.3 | 0 |
| Stream, pass 1 | 107.0 / 114.5 | 0/20 | 746.7 | 129 |
| Stream, pass 2 | 105.5 / 150.8 | 0/20 | 744.5 | 131 |

The largest gap over all 120 positions was 158.372 ms in pass 1 and
153.858 ms in pass 2. Video continued while the drag remained slow. Both
controls operate without a model, microphone or RTC link. The result
does not establish a task score, remote frame delivery or faster decisions.

### Local WebRTC video check

Run `PYTHONPATH=. python3 tests/browser_rtc.py` with the RTC dependencies,
Playwright and Chromium. An offline animated surface spends 50 ms per
render. A controller sends six drags through the browser process pipe.
The real Desktop track and Latest receiver exchange H.264 on two local
peers. Each peer uses an empty ICE server list. The receiver requests
100 image slots over ten seconds and reports timing on a data channel.
The diagnostic checks capture serials, receipts and actual pointer-up
positions. No guest, external gateway, audio or decision model is used.

| Mac run | Slots | Distinct IDs | Held slots | Max capture ms | Max receiver age ms | Endpoints |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Initial check | 100 | 100 | 0 | 56 | 36 | 6/6 |
| Repeat 1 | 100 | 98 | 2 | 51 | 106 | 6/6 |
| Repeat 2 | 100 | 99 | 1 | 60 | 107 | 6/6 |
| Repeat 3 | 100 | 97 | 3 | 61 | 150 | 6/6 |

The initial check inferred distinct IDs from the zero held slots. Each
repeat counted them directly. Each decoded 100 frames, yet the sampling
clock occasionally reused a frame. Receiver age is measured since the
last decoded frame arrived. It excludes any time spent reaching the
receiver. These controls measure video continuity and input delivery only.

### Pixel alignment and export controls

Use the same environment as the browser RTC test. Run
`PYTHONPATH=. python3 tests/browser_rtc.py --pixels` for the 1280×800
receiver, and append `--standard` for 1024×640. The fixture is an
offline Chromium page with a moving square. Each scripted point comes
from the actual JPEG in the local receiver's image-append packet.
The original capture centers are inspected after the operator closes
and joined by capture ID. After six trusted contacts the page exposes a
download containing only an offline test marker. The operator must
revoke a seventh request and export that marker once.

| Local receiver | Slots checked | Held | Max error per axis in viewport pixels | Contacts | Late request retired | Marker exported |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| 1280×800 preliminary | 100 | 0 | 0 | 6/6 | Yes | Yes |
| 1024×640 | 100 | 0 | 1 | 6/6 | Yes | Yes |
| 1280×800 repeat | 100 | 1 | 0 | 6/6 | Yes | Yes |

This covers loopback H.264, the browser source, the local JPEG encoder,
pointer delivery, cutoff and browser download. No live model, remote
gateway, original game, score parser, Xvfb or user desktop participates.
It does not prove perception on a remote service or export eligibility in
a real task. See the [post-run contact audit](display-capture.md#post-run-contact-audit)
for the separate display evidence.

### Which image supplied the coordinates?

The model and writer run on different clocks. While the model decodes
unit 0, the receiver may have already accepted slots 10–15. Those slots
cannot have informed the decision for unit 0. The live controller now
binds the last eligible slot at proposal time, capped by the image
acknowledgments and the end of the producing unit. This upper bound
cannot tell which image the model attended to. A transport break clears
the index. Neither the Pi queue nor a delayed result advances that bound.

The browser now receives two source serials for direct contacts.
`observed` still expires after 600 ms from the live admission image.
`basis` identifies the earlier accepted sample. Both must still be in
the contiguous cache. The writer compares the basis to its latest cached
image using the same local region and scene checks as an assisted click.
The basis expires at 1,200 ms even on identical pixels. Direct clicks,
mouse presses, moves with a button held and both ends of a drag require
this comparison. An owned release needs neither image. Ordinary keys
and plain pointer motion have no contact check. Locator clicks retain
their independent comparison against the image supplied to the locator.
A changed target can only be refused, never corrected by the operator.
Large animations can withhold otherwise valid actions. No check can
detect a change after the last capture.

Use `node tests/decision-coverage.cjs DIR/*/events.jsonl` separately for
each cohort. The audit compares the source JPEG digests at the model
boundary and admission. It excludes releases and counts one row per
confirmed post. Times are local milliseconds from capture notification
to proposal, including time before the corresponding slot was sampled.

| Frozen revision | Attempts | Posts | Newer admission | Different digest | Direct contacts with different digest | Age P50 / P95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 353354d | 13 | 1228 | 1228 | 1127 | 265 / 303 | 708 / 818 |
| 019b894 | 13 | 1107 | 1107 | 1013 | 214 / 224 | 727 / 840 |

These two prior runs used GUI-Owl for click coordinates. The direct
contact column covers coordinate presses and drags here. Digest changes
can reflect unrelated animation. The traces cannot establish a wrong
target, reconstruct missing pixels, or predict the new score.

Run `PYTHONPATH=. python3 tests/browser_decision.py` with Chromium,
Playwright, PyAV and Pillow. The offline driver generates 20 paired
layouts and alternates arm order. An input uses a point from frame 0
after eight 100 ms intervals. The control assigns frame 8 to both
clocks. The bound arm retains frame 0. Both use the same writer. A page
listener checks actual pointer events after dispatch. An initial fixture
attempt caught a white pre-paint surface and stopped. The reported runs
wait for paint and check the initial button in the fixture only.

| Change | Basis | Wrong clicks | Withheld | Correct clicks | Local dispatch P50 / P95 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Controls swap | Admission | 20/20 | 0 | 0 | 1.87 / 3.51 |
| Controls swap | Original | 0/20 | 20 | 0 | 3.20 / 3.83 |
| Distant indicator | Admission | 0/20 | 0 | 20 | 1.88 / 2.95 |
| Distant indicator | Original | 0/20 | 0 | 20 | 6.76 / 8.48 |

This is a scripted race test. No model, benchmark content or user
desktop enters it. Correct re-localization after refusal and live
completion rates remain unverified.

## Independent input check

This optional test never loads a benchmark, contacts a model or starts a
microphone. It sends six mouse holds at random positions and six key holds
through Pi and the live scheduler. A blank, offline Chromium page changes
color on press and records actual down/up events. A cleanup release is a
failed pair. Both plugin revisions receive the same generated controls.
The reference argument selects trusted local code and can be omitted.

```sh
ref=$(mktemp -d)
git archive 1af243d FlagDive/plugins/computer | tar -xf - -C "$ref"
node tests/browser-lease.cjs experiments/runs/goal1/pw/bin/python "$ref/FlagDive/plugins/computer"
```

On macOS with Playwright 1.61.0, the archived plugin completed 0/12 pairs
without cleanup and bdea6f1 completed 12/12. This isolates the scheduler
and driver using fixed tool proposals. It measures no model or task success.

## Initial integration diagnostics

[First 14 B1 probes](arena-diagnostics.csv) include startup failures. None of
these produced a complete ladder. No Arena aggregate or pass rate is implied.
The time limits, instructions, localization profile and implementation changed
during bring-up. Use the rows for diagnosis only. The rejected column counts
events, so an aborted review can overlap a posted input on an earlier build.

- Rows 01–05 exercised chunk sizing, missing follow-up after a misclick,
  narration, video interruption and an unsupported instruction field.
- On row 06, a 220-second patched run with GUI-Owl coordinate assistance
  reached the game and had 497 applied tool receipts. Only one of 222 posted
  inputs was a click. An image choice collided with another tool.
- On row 07 the bounded live queue admitted four clicks including Start, with
  196 key presses, 430 refusals and one finish request. The client retired a
  second late finish and closed with 2,940/2,940 accepted frames, 48 held,
  631/631 tool receipts and zero generated audio packets. The model stopped
  before the upstream report appeared. An early stop earns no verified result.
- Rows 08–11 isolate the virtual sink startup and standard service profile.
  A neutral-frame probe also rejected 1280×800 and accepted 1024×640 on that
  deployment. Row 11 accepted 260/260 images, but no call arrived. The echoed
  tool descriptions alone cannot establish comprehension.
- Row 12 used the same 26-second ceiling and full resolution with the patched
  service. It accepted 260/260 frames but only 50/51 tool receipts. The screen
  stayed unchanged. A two-action cycle defeated the consecutive-repeat guard
  and an aborted review of a posted input was misreported as a refusal.
  Subsequent builds retain six recent no-effect actions and separate posted,
  pending and cancelled inputs during cutoff. A single optional receipt unit
  runs with browser control revoked. This grace period cannot add actions.
- Row 13 repeated the 26-second patched solo diagnostic on cc4a257. The
  client dispatched four inputs on unchanged pixels, refused 54 proposals
  and applied 58/58 receipts. The 27th unit ran after revocation, four late
  proposals were retired and the session closed with no outstanding tools.
  The actor still missed Start. Preventing repeated input did not repair
  its understanding of the screen.
- Row 14 used the patched service with click localization and instructions
  allowing observation without a tool call. Four clicks and 58 key presses
  were posted. Three held images preceded the loss of transport after unit
  73. The sender saw no fresh capture for about 800 ms. The receiver logged
  a generic exception only, so the exact remote cause is unconfirmed.

The v3 Arena-only receiver reports the last decoded id at a gap, waits up to
600 ms for a new frame and still refuses any image already 380 ms old. The
sender gates dispatch when capture takes 300 ms, invalidates pending actions
and requires a newer image plus a drained return queue to resume. The world
clock keeps running. Count delayed, repeated and retired observations even if
the session subsequently closes cleanly.

### First verified B1 export

Row 15 ran with the v3 receiver and the client changes in af55602. The model
requested finish after about 280 seconds. Input was revoked. Only the official
world continued, with no actor access. The operator retrieved the detailed
report at 396.97 s. All five levels were valid, each with three timed-out
choices and a score of zero. **B1 average 0/1000.** The saved entry's SHA-256
was `e7b0a5a339e825f5917830e3ba009eb1f67bfbf598327c0f6e6659cf1364aae0`.
This is an assisted diagnostic with a real failure. It cannot establish an
aggregate, a solo score or a head-to-head comparison.

- MiniCPM-o chose Start. GUI-Owl 4B localized it. The actor then posted 162
  Space and 14 Escape inputs, with no additional click. 410 proposals were
  rejected. One finish plus those 587 requests yielded 588/588 applied
  receipts. No generated speech packets or transcript deltas.
- The model stream accepted 2,810/2,810 slots at 10 Hz, with 70 holds.
  P50/P95 age from local capture receipt to slot telemetry was 83/132 ms.
  This excludes guest capture, model processing and decision time. The
  receiver reported 195 lost RTP packets. Four gap warnings covered three
  distinct suspensions. Dispatch stayed closed through each suspension.
  Resume took 124, 144 and 237 ms from the first warning of each episode.
  This is one run, with no proof of sustained reliability.


See [the development diagnostics](arena-development.md) for the subsequent
trials. They remain excluded from aggregate results.

## Uniform input policy

All tasks receive the same [live controls](../FlagDive/plugins/computer/live-input.cjs)
within a track. Pi registers them before receiving the user instruction. The
only track difference is point input versus a target description for clicks.
Each run records the tool digest and a source fingerprint. The legacy
`FD_ARENA_POLICY` switch is rejected. The grounded and bounded diagnostics
in history used brief-dependent tools. Exclude them from aggregate scores
and generalization claims. Their failures remain in the diagnostic record.

The operator supplies the upstream prompt verbatim. No program decides an
action or changes tools based on its wording. On the standard service the
existing transport carries the original user text in labeled segments after
the fixed tool descriptions. Keep that channel distinct from native text
injection on the patched service. Neither path grants new actions.

The browser host supports short typed values and single-input leases.
One mouse button or one alphanumeric key can be held for three seconds.
Movement does not renew it. Expiry, end, an input fence or loss of the
controller releases it. A blocked browser call can delay release.
Repeated pointer moves to the same point can be refused without canceling
the next click. Waiting requires no browser action.

Assisted clicks compare the source JPEG with the latest captured frame.
Require a source at most 1.2 s old and latest frame at most 380 ms old.
When the digest changes, require exact RGB equality in a 160 × 160 region
around the point and mean absolute difference at most 1 per channel
across the image. The check never chooses a point. The user goal still
needs verification. Exact pixels alone cannot establish semantic success.
