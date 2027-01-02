# An independent video source during browser stalls

A blocked page can also block its screenshot. On an isolated Linux guest,
a 1,350 ms busy interval outlasted an ordinary 1,200 ms screenshot deadline.
The underlying window could still be sampled. This experiment measures
whether that path keeps the video stream moving and whether any change
carries over to interaction.

## Run on the disposable guest

Follow the [runner setup](arena-run.md). The default `browser` source keeps
the headless Chromium path. For the optional `display` source add Xvfb,
xauth, python-xlib and Pillow with XCB support to the guest. Put
`private_view.py` next to `host.py`. Copy the matching operator from the
same revision as the controller. Set `FD_BROWSER_CAPTURE=display` on the
controller for every assignment in a separate run. The launcher starts
one isolated, offline, sandboxed Chromium under a fresh Xvfb session.
Never point it at a personal desktop. The guest command and the source
fingerprint change with this option. An unknown source or a mismatched
operator fails closed.

Before loading the task the guest checks a black and white calibration
rectangle on a blank page. Only a 1:1 crop covering the complete 1280×800
viewport is accepted. A second visible X window or geometry drift fails
the capture. Navigation, another page, a crash or closure permanently
invalidates the scope. Neither the calibration page nor the browser chrome
is an input to the model. In four preflight lobbies the same crop matched
the browser screenshot within 0.86–0.93 mean absolute RGB levels out of
255. Shifting a reference three pixels on either axis gave 5.23–7.16.

The operator thread still owns every Playwright call and input. A worker
answers outstanding image requests during synchronous input and terminal
checks. It joins before the operator acknowledges the command. The
intermediate frames clear the input cache. They cannot renew an action
lease or serve as evidence of a completed operation. Capture can reread
a frozen surface. A new sample does not prove that Chromium rendered a
change. A blocked Playwright call can still delay interruption and receipt
delivery. This experiment changes both windowing and image acquisition.

## Post-run contact audit

`python3 -Bm benchmarks.arena_contact --summary DIR` reads only attempts
with an exit file under the operator's cohort directory. It requires the
frozen 1280×800 display profile and reports the track separately. It binds the first confirmed
delivery to a matching initial click proposal, accepted slot in the
producing unit, capture epoch, source digest, original point conversion
and host receipt. A missing or changed admission image rules out this comparison,
even if the view subsequently returns to the original pixels.
For `solo` the proposal itself must supply the point. For `owl4b` the
proposal must supply only a description and exactly one matching 4B
locator result must provide the coordinates before dispatch. The live
client checks the returned frame reference. The historical result event
does not contain the locator's PNG or its digest, so the offline check
can verify the logged point but cannot independently authenticate the
image that the locator processed. Do not pool the two tracks.
The digest covers the source JPEG before H.264 encoding. The `different`
count includes every later source capture, including intermediate or
unsampled images. A new capture ID can contain identical pixels.
These checks cannot establish where the model attended, whether a
control was activated or why the page changed.

Once **all attempts have exited**, the independent operator can use
`--private DIR` to prepare input for `arena_contact.py --guest`.
Keep that JSONL stream private and isolated from model sessions. It
contains historical points and hashes. The private mode requires a
matching final cohort audit. Run the guest script with the same pinned
operator files, asset tree, Chromium, dedicated user and fresh Xvfb
settings as above. Feed the stream on stdin with the script next to
`host.py`, from the directory containing `skydive-arena`.

Only the normal lobby configuration runs. No recorded press is replayed.
The guest reads a generic hit test at the old point only between two
exact full-frame matches, and requires a matching browser version and
prompt digest. The output excludes labels, points, selectors and alternative
targets. A control may have the wrong purpose. An unmarked surface may
still handle input, for example on a canvas. A recreated focused window
cannot establish original focus. Dynamic or nonmatching images remain
unresolved. These diagnostics do not change the upstream score.

## Controlled pressure check

Run from a checkout on the isolated guest as the unprivileged operator.

```sh
PYTHONPATH=. xvfb-run -a -s "-screen 0 1600x1000x24 -nolisten tcp" \
  python3 -Bu tests/browser_display.py
```

The offline page checks trusted pointer events at opposite corners. The
test then blocks the renderer during a read while a 10 Hz requester allows
at most one outstanding frame. It decodes all 17 H.264 images, checks
the color change after the stall, rejects a stale click and, in display
mode, rejects the intermediate serial and an additional window. No model,
upstream assets, gateway or scoring loop participate.

[Six alternating runs](display-pressure.csv) on the same guest at
`79b35e1` used the order browser, display, display, browser, browser,
display. The blocking reads lasted 1,338–1,368 ms. The browser path
produced zero images during each block. Its three longest gaps were
1,439, 1,442 and 1,441 ms. The display path delivered 14, 13 and 13
images with longest gaps of 258, 185 and 154 ms. Each run registered
only the two intended pointer events. An earlier test driver incorrectly
waited on an already queued request and slept after each response.
It was corrected before measuring these intervals.

## Live probes

[Per-attempt audit](display-probes.csv) from two previously problematic
environments. These are diagnostic 40-second caps on a single operator,
not a full cohort. A receipt grace unit can add ten 100 ms slots. The
model is MiniCPM-o 5.5 on the patched service, using Pi, browser audio
and pixels only. No locator, AX, task-specific controls, additional
decision model or task prompt beyond the unmodified upstream instructions.
Chromium 156.0.8078.159 runs in a fresh offline context each time.

The preliminary batch `pilot1` included three short probes. During the
fourth startup a controller change no longer matched the guest. The
operator hash gate rejected that attempt before any model input. Keep
it separate from the subsequent four fresh runs at one revision.

For `fixed1`, use revision `79b35e1` and the standard launcher. Run
`node benchmarks/run.cjs CODE FRESH_DIRECTORY patched 40 solo` in the CSV
order, with `FD_BROWSER_CAPTURE` set to the source column. Each source
has a single actor hash across both tasks. Tool declaration hashes match
across modes, and the upstream instruction hashes match within each pair.
Use `benchmarks/arena_trace.py` for the counts. Source gaps are differences
between successive guest JPEG readiness timestamps in `source.image`.
The controller's `age_ms` measures elapsed time between local capture
notification and receipt of the corresponding RTC slot. It omits earlier
guest work and does not measure inference latency. A held slot reuses a
capture ID. Two different IDs can still show identical pixels. A post
confirms dispatch. A pixel change alone cannot confirm the intended effect.

| Fixed run | Source gap P95 (ms) | Held / accepted | Controller age P95 (ms) | Posts / calls | Changes after posts |
| --- | ---: | ---: | ---: | ---: | ---: |
| E2 display | 105.2 | 1 / 410 | 141 | 5 / 92 | 0 |
| E2 browser | 116.9 | 1 / 410 | 98 | 6 / 91 | 0 |
| E4 browser | 155.8 | 17 / 410 | 138 | 11 / 108 | 1 |
| E4 display | 104.0 | 2 / 410 | 56 | 10 / 92 | 1 |

All four drained, with zero post-cutoff requests and zero unresolved
posts. All four reached the input budget without a detailed export and
exited nonzero. Neither source produced a score. The live runs did not
reproduce the 1.35 s stall. Source spacing improved on both pairs but
controller age worsened on E2. The display source still had 76 and 70
refusals for repeated actions without a visual change. Faster reads
alone gave no evidence of better recovery. Leave the option off by
default. Do not use these short runs to estimate completion rate.

## Frozen solo cohort and startup audit

[Thirteen scheduled attempts](arena-uniform-06.csv) used the same Pi controller
at `960b080`, MiniCPM-o 5.5, patched service, 1,000 ms units and 10 Hz
display slots. The original registry order and prompts were retained.
One run per task, no retries. Execution paused between D2 and E1. The
original operator resumed with matching local and guest fingerprints. No
active attempt was resumed mid-game. No locator, semantic UI, M4, secondary
decision model or task-specific routing was used.

**0/13 valid exports. Aggregate unavailable.** All 13 sessions passed the
clock and media drain checks. Twelve ran to budget. C2 issued finish.
None supplied a detailed report. A missing report leaves the score blank.
The batch audit and its independent replay agreed.

- All 73,230 scheduled image slots were accepted. All 15,897 tool receipts
  were applied. Only 2,901 browser inputs were posted, including 15 clicks.
  There were 12,995 rejections, including 10,040 repeats without a visual
  change and 1,228 stale dependent actions. These count events, not tasks.
  First posted input after session readiness took 1,717 / 1,829 ms at
  P50 / P95 (nearest rank, 13 samples). A posted input may miss.
- Ten tasks had one unique source JPEG each. Of 481 observed post-input
  changes, 479 came from A1. The first contact could be bound to an
  exact, stable lobby reproduction for 12/13 tasks. All 12 returned
  `unmarked`. A1 was unresolved. The first-click records from the frozen
  audit and the stricter current audit agreed byte for byte.
- B1 had one click, followed by 5,999 source captures identical to the
  initial view. A separate post-run check compared that click with the
  visible Start control between matching full-frame digests. It missed.
  The page was still showing the lobby. No click was replayed. A focused
  reproduction alone cannot establish the original focus.

### Separate startup probes

[Two B1 diagnostics](arena-startup-diagnostic.csv) used the frozen actor
with observation-only logging, first solo, then the pre-existing optional
4B coordinate locator. MiniCPM-o chose every action. The locator arm also
changes the click argument from a point to a description. Both ran on
separate disposable displays with the same original instruction, no
automatic start and no state feedback from the observer. Their 45-second
caps each included a further one-second receipt drain. Neither produced
an export. They are excluded from all cohort scores.

| Observation | Direct | Coordinate assisted |
|---|---:|---:|
| First press on Start, checked after exit | No | Yes |
| Final screen | Lobby | Playing |
| Different source captures after first click | 0/449 | 443/443 |
| Distinct JPEGs sent to the backend | 1/460 | 40/460 |
| Accepted images | 460/460 | 460/460 |
| Non-silent 20 ms PCM packets | 0/2,300 | 206/2,300 |
| Accepted PCM packets | 2,300/2,300 | 2,300/2,300 |
| Matching cumulative PCM digests across all three taps | 46/46 | 46/46 |

We compared the uncompressed PCM stream at the private Linux monitor
reader, the Mac sender and the gateway's WebSocket upload once per second.
The backend acknowledged the ordered packets and reported 46,000 ms
consumed in each run. No backend waveform or internal model features were
inspected. A separate blank Chromium page sent a 500 Hz calibration tone
through the same private sink configuration. The monitor measured 500 Hz
and 76 non-silent packets after 65 silent packets. No physical microphone
or speakers were used.

For video, every fifth source image was sampled before H.264 encoding.
After decoding and JPEG compression we joined the uploaded image to its
source serial through the slot and capture records. Each comparison
thresholded a 32 by 20 grayscale reduction at 192. The median / maximum
number of different bits out of 640 was 4 / 4 (92 pairs) and 1 / 12
(91 pairs), respectively. These coarse checks can detect a large mismatch.
They cannot confirm pixel-perfect text, fine detail or model attention.

The observed silent B1 failure occurred before game audio started. A
valid click using optional coordinate assistance reached gameplay and
delivered sound over the same media path. This one pair does not estimate
an improvement in task completion or the effect of magnification. The
full assisted cohort remains paused. No runtime default was changed.
