# Speech and tool-slot diagnostic

## Acoustic controls at 10 Hz

This separate diagnostic uses the live-input declarations with descriptive
clicks and a neutral gray image. It bypasses WebRTC and the browser. There
is no executor, locator, keyboard access, microphone, playback or reminder.
The patched MiniCPM-o 5.5 service sees fresh sessions with five seconds
of paced 16 kHz PCM, ten JPEGs per second and a one-second processing unit.
The client declines proposals with a dry-run receipt. It may send one
more second of silence with admission closed to drain pending receipts.

Use an idle private forward on loopback port 51284. On macOS, with Pillow
and the Samantha system voice, choose a new private directory and run

```sh
python3 -B tests/cue_inputs.py "$LAB/input" 3110698903
node benchmarks/cue-probe.cjs "$LAB/input" > "$LAB/out.jsonl"
```

Four sampled digits give eight pairs. For speech, only the synthetic
waveform carries the digit. For a 300 ms tone at 740 Hz, the user brief
specifies a digit and asks for a key press only on hearing a beep.
Each pair has an identical silent control, with the same brief, JPEG
and observation duration. Repeat in both spoken-slot modes, alternating
order across pairs. Quiet requests 601 listen decisions. Zero allows the
model to speak. Both use the same end condition. The full set has 32
rows. Keep failures, interrupted attempts and new runs separate.

Compare the first proposed key and its zero-based media unit with the cue
interval. Count any tool on silence or before the cue unit separately.
Count extra calls and malformed arguments. Milliseconds start at ready,
not at speech end. Correct proposals do not establish input delivery.
Hashes allow checking that a control changed only PCM. System voices
and JPEG encoders may differ across machines.

The first short pilot used the first digit (6), with a 1,200 ms onset.
All seven completed sessions drained 50/50 images each. Both spoken
requests produced one correct key proposal in unit 2 (quiet 3,380 ms,
free 3,378 ms). The quiet beep produced one correct proposal in unit 1
(2,397 ms). All four silent controls produced zero proposals. No
generated audio packets were observed. The pilot stopped during the
eighth session when the independent operator needed the service again.
This one digit gives no estimate of performance during a changing task.

### Full paired run

[32 fresh sessions](cue-probe.csv) used the seed above and the same frozen
probe (`18d82c6`). The short pilot is excluded. Every session consumed
80,000 samples and accepted 50/50 images. The maximum input schedule slip
was 6 ms. Each of 16 sound-present sessions had one proposal with an explicit
negative receipt consumed. No malformed calls or extra proposals occurred.

| Condition | Correct first key | Silence without calls | Cue onset to any proposal, P50 / P95 ms | Generated audio packets |
| --- | ---: | ---: | ---: | ---: |
| Speech, quiet | 3/4 | 4/4 | 2,600 / 2,997 | 0 |
| Speech, free | 3/4 | 4/4 | 2,692 / 2,996 | 6 |
| Tone, quiet | 4/4 | 4/4 | 1,196 / 1,798 | 0 |
| Tone, free | 4/4 | 4/4 | 1,197 / 1,896 | 4 |

Nearest-rank latency starts at the synthetic clip offset and includes
incorrect proposals. The audio packet count is model output, not playback.
Both speech modes proposed a click for the same request for key 9.
The tone trials with a text-specified digit elicited the right key even
for that digit. With four unique utterances, one voice and a fixed image,
this neither isolates the reason for the click nor rules out interference
from speech generation during complex tasks. No benchmark reward is involved.

## Screenshot channel

[Raw counts for every session](slot-probe.csv). Open a private loopback
forward to the same patched service as the [screenshot client](verified.md).
Use only a clean, non-personal Ubuntu desktop JPEG up to 524288 bytes.
Run the following five times, preserving all rows separately.

```sh
node benchmarks/slot-probe.cjs path/to/clean-lab-desktop.jpg
```

No operator is connected. No clicks are executed. Every complete proposal
receives a negative dry-run result. Each fresh session has the same four
observations with silence as PCM input. A fifth unit is allowed only for
draining tool receipts with further inputs disabled. Output audio is counted
and discarded. Durations measure local session-ready to first proposal.
Wall time per submitted unit can be shorter than one second. This does not
measure microphone, live video, Pi execution or task completion.

The two requests ask to wait without tools or to click an icon once. Both
use identical declarations and input channel. The baseline uses the existing
screenshot instruction. The other instruction explicitly names the model's
input and non-spoken slots, asks for no_action during waiting and one tool
call followed by a slot boundary when acting. The wording varies as a whole.
Quiet mode sets force_listen_count to 96. Zero allows the model to decide
whether to speak. This varies the sampling constraint, not an audio mute.
The desktop JPEG digest was
`737aad5f556609361ea3163ce36414e635afb09ee68b8d7377a0d128e3826078`.

All 20 idle sessions produced no tools or speech. In the other 20 sessions
the first call was a click. Results below cover only that click request.
P95 uses nearest rank, the maximum here.

| Instruction | Quiet | Multiple proposals in first unit | P50 / P95 ms | Later proposals | Generated audio packets |
| --- | --- | ---: | ---: | ---: | ---: |
| Baseline | yes | 5/5 | 459 / 497 | 0 | 0 |
| Baseline | no | 5/5 | 458 / 501 | 0 | 0 |
| Slots | yes | 0/5 | 405 / 407 | 2 | 0 |
| Slots | no | 0/5 | 428 / 488 | 0 | 18 |

The baseline emitted click and wait together. The explicit policy emitted a
single initial click, though two quiet sessions proposed another click after
a refusal. There is no evidence here that speech alone caused stalls.
The sample is small, order was fixed, the desktop was static and all inputs
were refused. Retain Pi arbitration, verification and terminal guards. Do
not treat these probes as successful actions or benchmark trials.

### Paired offline browser control

Run `node tests/browser-options.cjs /absolute/path/to/playwright 8722d071fa02558d 0`
with a local Playwright package, Chromium and a private Omni tunnel on
127.0.0.1:51284. The 16-character hex seed produces an offline form with
eight shuffled options and a request for two selections. Each arm starts in
a fresh context at 1920×1080. The harness checks identical initial image hashes.
Pi receives proposals from the screenshot session with a default cap of
four slices, silent
one-second inputs and the same six-step cap. No judge feedback reaches the
model. Browser input stays inside a disposable headless context.

| Arm | Pointer tool schema | Instruction policy |
| --- | --- | --- |
| 0 | grouped | bound |
| 1 | separate | bound |
| 2 | grouped | slots |
| 3 | separate | slots |

Rotate the final argument through 0–3 over fresh seeds. Each block adds the
rotation modulo four to the order 0,1,3,2. The policy comparison changes
the entire instruction, including shortcut guidance. All arms retain the
same input checks, field inspection and recovery policy. The default
evaluation entry point does not select an arm based on task content.

For a matched image processing comparison, set the optional argument after
rotation to `1`, `4` or `9`. This changes the negotiated maximum slice count
per image, not the number of images, input events or seconds per turn.
The endpoint must confirm the requested cap. Neither negotiation nor the
client logs prove the provider used that many crops. Match input hashes,
seeds, instructions, arm order and guard version across caps. Separate first
press accuracy from the first option changed and from final success.

Read the checked set only after the session ends. Count exact sets, report
failed or incomplete blocks separately and keep every trial. The first DOM
change may follow several misses. Timing includes session startup and the
local browser, with no estimate of microphone or physical desktop latency.
This diagnostic provides no upstream benchmark score.

For independent coordinate calibration, run
`node tests/browser-geometry.cjs /absolute/path/to/playwright`. This sends
no model requests. It checks the decoded JPEG and CSS viewport, converts
110 pixel locations to normalized tool points and measures the browser's
actual pointer-down events. Chromium 149.0.7827.55 at 1920×1080, DPR 1
delivered 110/110 with maximum absolute error of one pixel on each axis.
This bounds rounding for this browser path only. It says nothing about
how the model interprets a resized image or how the guest OS delivers input.

New runs also count left pointer-downs separately from change events, with
each hit classified after shutdown as requested, another option, or outside
all options. A drag contributes one press and a double click can contribute
two. A DONE with an incorrect final set is recorded even if some changes
were correct. Older results without pointer data cannot establish hit rate.

### Receipt ordering control

The first eight closed episodes of the frozen `aff8cbd` pilot had 11, 32,
26 and 4 nonempty primary units with 1, 2, 3 and 4 proposals respectively.
For a transport-only check, instantiate one screenshot client per unit,
offer that many empty wait calls, immediately refuse each additional call
and return a dry-run refusal for the first after unit completion. No private
arguments, original actions, model calls or environment steps are needed.
Count emitted outputs before the unit boundary and those overtaking an
unresolved earlier call.

| Client | Sent | Early | Out of order |
| --- | ---: | ---: | ---: |
| `ffe076b` | 169 | 96 | 96 |
| `b5321f4` | 169 | 0 | 0 |

This measures client emission only. The two error columns overlap. Use
`node --test tests/verified.test.cjs` to check the invariant across all
supported batch sizes including reversed verdicts. The model's response
to better ordered feedback requires an independent experiment.

### Paired inference results

[All 64 runs](browser-options.csv) cover eight independent form layouts,
four arms on each and two revisions. Use the listed seed with rotation
`block % 4` and check out the corresponding revision for each run. We
compared the initial screenshot hashes for every pair. The patched
MiniCPM-o 5.5 endpoint used one session per arm. No auxiliary model,
microphone, accessibility data or DOM observations informed the actor.

| Revision | Exact set | Incorrect DONE | Clicks but no change event | Calls / applied | First input P50 / P95 (ms) | Session P50 / P95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `ffe076b` | 8/32 | 5/32 | 10/32 | 168 / 168 | 858.5 / 1026 | 3179 / 6491 |
| `b5321f4` | 8/32 | 4/32 | 10/32 | 143 / 143 | 937 / 1130 | 3015.5 / 6050 |

All four arms passed the same two layouts on both revisions. No pair
flipped outcome. Four of five incorrect DONEs before the fix and three of
four afterwards had no change events. Applied results include refusals.
Posts include waits and termination. First input excludes both and measures
submission, not visible effect. Session time includes failed attempts
that ended early. P50 is the median and P95 the nearest rank.

All reference runs preceded the ordered runs. Each block used a guest
reset interval with no competing pilot request, finishing by 22.32 s
after boot. Cache effects and time drift remain possible. At block 5,
position 0 on the reference build, an extra setup attempt ended before
the first screenshot hash or model connection, with no calls or inputs.
The cause was not captured. We retained the failure separately and reran
the same seed and rotation. The table includes every model session.

Keep ordered receipts for protocol correctness. The lower proposal count
did not improve the verified outcome. Several incorrect completions came
after no changes, but the actor has no access to the evaluator. Subsequent
tests should separate pointer hits from effects and challenge finish claims
using fresh observations, without teaching the agent any form-specific rule.

### One extra decision after feedback

[All 32 sessions](browser-followup.csv) use the browser path in
`c0d001f` on the patched MiniCPM-o 5.5 endpoint. Each of four new seeds
has the same four arms above. They are correlated trials on **four**
layouts. Run `node tests/browser-options.cjs /absolute/path/to/playwright SEED BLOCK 4 off solo`
and repeat with `followup` in place of `off`. Reverse the order on odd
blocks. Each batch ran during a guest boot gap. Initial image hashes
matched within each block. Neither arm used auxiliary inference, voice
instructions, AX, DOM observations or judge feedback. These are silent
screenshot decisions in offline Chromium, separate from OSWorld and
live video tests.

| Policy | Exact set | DONE / wrong DONE | Calls / applied | First input P50 / P95 (ms) | Session P50 / P95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Off | 3/16 | 4 / 2 | 76 / 76 | 912.5 / 1157 | 2877 / 6633 |
| Follow-up | 4/16 | 6 / 2 | 72 / 72 | 932 / 1056 | 3320 / 7802 |

The final selection was correct in both runs of three pairs, only with
follow-up in one pair, and in neither run of twelve pairs. A correct
selection did not require a DONE. Of ten matching live views at the
extra decision, all followed an idle reminder. Seven yielded no input.
The other three produced clicks. Two hit a requested option, one landed
outside, and only one session ended with the exact set. Neither wrong DONE in the enabled group used
the extra decision. No format repair was exercised. The comparison
does not establish a general gain, and the median session took 443 ms
longer. Keep the [extension](verified.md#bounded-opportunity-after-feedback)
off by default.

Audit the immediate click separately from later inputs. In this sample
every post is CLICK, WAIT or DONE, with one pointer hit per CLICK. For
rows with `next_post=CLICK`, count the CLICKs before the zero-based
`step` and use that count as the zero-based index into `hits` to recover
`next_hit`. In block 0, arm 0, the follow-up was the fourth click
(outside), while the fifth and last click hit a requested option.

### Waiting and single-action feedback

The [32 browser sessions](browser-wait.csv) use the `6d54be5` browser
actor on the patched MiniCPM-o 5.5 service. The operator ran the
unrestricted fixtures before adding the keyboard instruction. The
actor and tool code matched in both snapshots. Run
`node tests/browser-options.cjs /absolute/path/to/playwright SEED grouped 4 off solo FIXTURE`
and replace `off` with `separate` for the comparison. Use the order,
fixture and random seed in the ledger. Every pair started on identical
pixels in a new offline Chromium context. There were no task hints,
other models, DOM input to the actor, or live video or voice.
The judge checked the controls after session close. Only one input
per unit could pass Pi. The six-post limit includes WAIT and DONE.

The separate policy describes waiting as a stand-alone action. Any
conflict involving a wait receives a specific refusal. Neither policy
queues a discarded action for later execution. The descriptions and
refusals changed together.

| Policy | Exact lists | Exact checkboxes | Correct DONE | Wrong DONE | Mixed wait and input units | Calls applied | Session P50 / P95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Off | 1/8 | 2/8 | 3/16 | 3/16 | 10 | 78/78 | 2538 / 10434 |
| Separate | 0/8 | 3/8 | 0/16 | 0/16 | 0 | 79/79 | 2857.5 / 6779 |

Two pairs passed in both arms. Each arm had one unique success. Of the
ten mixed units, only one posted WAIT first. The experimental policy
never triggered its new refusal. Stand-alone DONE disappeared, including
all correct DONEs. First input P50 / P95 was 842.5 / 937 ms for 16/16
reference attempts and 851 / 3806 ms for 15/16 separate attempts. The
other session had no input. Keep this policy out of the default.

In the two arms, 10 and 12 units contained a pointer proposal and
finish together. Finish was refused. Eight and ten of those units were
followed by three units without a new tool call and then a stop.
The final selection was wrong in 8/8 and 7/10 of those cases. This
temporal association cannot establish what the model believed.
`batches` uses a pipe between completed units and a dash for no admitted
call. The ledger includes receipt drains. `post_units` is zero-based.

The [keyboard-only diagnostic](browser-wait-keyboard.csv) reused the
eight list layouts with identical initial image hashes. Use fixture
`keyboard`. The request specified keyboard input without describing
steps. The judge also required keyboard-only posts. All 16 sessions
met the input restriction but neither arm solved any of the eight
assignments. Zero waits occurred. Off admitted 112 calls and separate
110. Each issued 48 key presses over eight sessions. In all eight
reference sessions, the six decision units proposed 2, 2, 3, 2, 2 and
3 keys respectively. These counts do not show that the keys were
identical or that executing them together would have worked. This
diagnostic cannot measure recovery after waiting.

### Keyboard step limit

For Linux editing commands, see the [independent keyboard and selection
diagnostic](browser-edits.md). It uses a separate field and new browser
sessions with the same one-unit receipt accounting.

[16 independent re-executions](browser-key-budget.csv) at `51fcb3b`
compare the same eight keyboard-only requests with six or twelve posts.
Use `node tests/browser-options.cjs /absolute/path/to/playwright SEED grouped 4 off solo keyboard LIMIT`
with the ledger's order and limit (`mode`). Both arms used the reference
policy, without either experimental reminder or wait feedback. The
initial image hashes matched within every pair and matched the earlier
list layouts. These are repeated layouts. Do not pool the trials.

| Limit | Exact final | Ever matched | Key presses | Extra keys identical / different | Control changes | Wrong DONE | Session P50 / P95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 6 | 0/8 | 0/8 | 48 | 33 / 31 | 29 | 0 | 4057 / 4148 |
| 12 | 0/8 | 0/8 | 91 | 64 / 56 | 40 | 1 | 7162.5 / 7343 |

The judge recorded both selections on a native change event and compared
them to the requested values only after the actor stopped. No observed
transition ever reached the exact pair. Both arms used only the keyboard.
All 112 and 213 tool results were applied respectively. Each extra key
was refused and compared with the first key of its unit after Linux
key-name normalization. No key values were exported. In the longer arm,
seven sessions exhausted the limit and one finished early with the wrong
state. More steps did not fix this workload. Equality alone cannot tell
whether a repeated key is intentional, nor show what a later key would
do with a different focus. No withheld inputs were replayed.

### Short navigation groups

[16 sessions at 384dfaa](browser-navigation.csv) compare `off` and
`nav` using the keyboard command above with limit 6. The navigation
experiment used a new control on the same eight previously seen layouts.
Nothing in the user instruction, model vocabulary, step limit or Pi
permissions changed. This probe is available only in the isolated
browser driver. The regular OSWorld operator still admits one action.

The browser can hold up to two *unsubmitted* keys from a single model
unit. Only unmodified navigation keys are eligible. Tab may end a
group but cannot lead to another key. Conflicts, malformed arguments,
an unsettled prior unit or a fourth proposal invalidate the tail.
Each key counts against the post limit and passes through Pi separately.
After a visible change, the next key requires a live match to the
new observation within 500 ms of the completed proposal unit.
The model sees the next screenshot after the group, not between
keys. No effect, revocation, a stale scene or expiration stops the
remaining keys. The protocol never replays a previously refused action.

| Policy | Exact final state | Correct / wrong DONE | Key presses | Extra keys posted | Calls applied | First input P50 / P95 (ms) | Session P50 / P95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Off | 0/8 | 0 / 1 | 45 | 0 | 106/106 | 838 / 878 | 4086.5 / 4235 |
| Navigation | 3/8 | 0 / 0 | 48 | 17 | 69/69 | 838.5 / 889 | 3130 / 3643 |

All three successes were observed by the independent judge at cutoff.
There was no verified model stop. Seventeen units delivered two key
presses and none delivered three. The shorter session time includes
failures and comes with fewer model units. It does not measure speech
latency. Matching pixels in a disposable page cannot verify that a
real desktop still has the same focus or that the user has not taken
over. This remains a browser-only diagnostic.

### Same screen, different requests

The [80 attempts at e0fa3d8](browser-navigation-contrast.csv) used
20 previously unseen layouts. Each layout had two requests, changing
both targets while preserving initial pixels. Both policies received
both requests in new contexts. These are 40 paired requests clustered
in 20 layouts. Keep this cohort separate from the eight earlier layouts.

Run `node tests/browser-options.cjs /absolute/path/to/playwright SEED grouped 4 MODE solo FIXTURE 6`
in ledger order, substituting `off` or `nav` and `keyboard` or
`keyboard-alt`. As above, MiniCPM-o 5.5 used silent screenshots on the
patched service and no other decision or localization model. There was
no audio task, live stream, accessibility hint or DOM observation in
the input. The independent judge required both requested values **and**
keyboard-only posts. One session in each arm used a click and failed.

| Policy | Exact and keyboard-only | Correct / wrong DONE | Keys | Calls applied | First input P50 / P95 (ms) | Session P50 / P95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Off | 1/40 | 0 / 3 | 224 | 531/531 | 837.5 / 928 | 4096 / 4495 |
| Navigation | 13/40 | 0 / 3 | 227 | 339/339 | 838 / 934 | 3141.5 / 4105 |

Navigation gained 13 requests, lost one and missed the other 26 in
both arms. Of 20 layouts it solved both requests on three, one request
on seven and neither on ten. The control solved one request on one
layout. Final selections differed between requests on 19/20 and 16/20
layouts, respectively. Different outputs alone cannot prove instruction
following. Every successful final state occurred at the six-post cap.
Every standalone DONE was wrong. The median session reduction of 954.5 ms
includes failures. First submission time was essentially unchanged.

The navigation arm issued 76 two-key groups and one three-key group.
No expiry or live mismatch was logged. This does not establish safety
on another application. The default operator is unchanged.

Run `node --test tests/verified.test.cjs` to check the shared initial
image hashes, both policies per request and the recorded outcomes.
The outcome digest covers only the ordered pair of synthetic selections
at shutdown, encoded as UTF-8 JSON. The test recomputes the target pair
from each seed and request variant and separately checks the posted
input types. It cannot reconstruct the model session from these hashes.

### Feedback after an input and a finish in the same unit

[All 32 sessions](browser-mixed-finish.csv) used `1d67220` on 16 new
layouts. Use the grouped command above with `off` and `mixed`. This is
a fresh control. Neither arm used the stand-alone wait change.
Both started on the same screenshot within each pair. Only the operator
received the results of the independent DOM check after shutdown.

The existing finish guard rejects a claim made alongside another action.
If the input was posted, its effect was observed, the next unit consumed
all outstanding receipts and produced no candidate, the experiment
advanced a reminder by one unit. It told the actor the input had been
sent and the finish had been declined. The actor still had to inspect
the new screen and choose a fresh action. It received no extra reminder,
step, target or permission. The test changed timing and wording together.

| Policy | Exact lists | Exact checkboxes | Correct / wrong DONE | Calls applied | First input P50 / P95 (ms) | Session P50 / P95 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Off | 1/8 | 4/8 | 2 / 1 | 92/92 | 858 / 997 | 2716 / 5697 |
| Earlier reminder | 1/8 | 4/8 | 5 / 3 | 89/89 | 844.5 / 944 | 3293.5 / 6241 |

Four pairs were correct in both arms. Each arm had one unique success.
The first click hit a requested option in 3/16 attempts per arm.
Nine of ten mixed finishes in the control and one of nine with earlier
feedback were followed by three consecutive units with no admitted call.
These are conditional counts on different subsets. Of the nine sessions
with the new reminder, four had a correct DONE, two had a wrong DONE
and three had none. Both wrong DONEs after a reminder had zero changes.
This reduced observed silence without improving final state. Keep the
experiment disabled in the default operator.

### Pointer hit audit

[Matched trials](browser-hits.csv) on eight **new** layouts used the same
four arms. The independent judge classified the actual left pointer-down
events after shutdown. Requested means either requested option. Other means
a different option. Outside means no option. All 64 sessions had a first press.
The unguided reference ran before the review build, with a maximum of four
image slices on each. Compare within this table only.

| Revision | First requested / other / outside | Exact | Wrong DONE | Calls / applied | First input P50 / P95 (ms) | Session P50 / P95 (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `ea3084a` | 11 / 6 / 15 | 5/32 | 3 | 179 / 179 | 942 / 1043 | 4018 / 7027 |
| `1bb2f0d` | 11 / 6 / 15 | 4/32 | 3 | 176 / 176 | 972 / 1121 | 3656 / 7432 |

After a first miss neither build recovered the exact set (0/21 on each).
Of 32 pairs, 27 failed on both, four passed on both, and one passed only on
the reference. That last case triggered neither new review. The new build
challenged one finish and flagged one repeated wait in separate trials.
Neither recovered. A held finish was followed by no useful decision.
The comparison cannot establish a benefit or attribute the lost case to
the review. Keep it off by default. To reproduce with the current runner,
pass `4 review` after rotation to enable the experiment or `4 off` for the
reference. The user instruction, action permissions and scoring stay fixed.

### Image slice comparison

We reused the 32 review-enabled rows for `1bb2f0d` from [the hit audit](browser-hits.csv)
and ran [32 paired sessions](browser-single-slice.csv) at `b8b021c` with
the cap set to one. These are 96 unique sessions across the hit audit and
slice comparison combined. Match on block, position, seed, arm and initial
JPEG hash. Both configurations used the same actor, model, input image,
screen review and action permissions. Only the slice cap supplied to the
session changed. The four-slice condition ran first. On the current runner,
specify `4 review` or `1 review` after rotation.

| Maximum slices | First requested / other / outside | Exact | Wrong DONE | Calls / applied | First input P50 / P95 (ms) | Session P50 / P95 (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 4 | 11 / 6 / 15 | 4/32 | 3 | 176 / 176 | 972 / 1121 | 3656 / 7432 |
| 1 | 1 / 11 / 20 | 1/32 | 2 | 243 / 243 | 820 / 975 | 4058.5 / 5748 |

Of the eleven first hits at four slices, one remained a hit at one slice,
eight landed outside the controls and two hit other options. No first miss
became a first hit. Three formerly correct sets became incorrect. These
results support keeping four as the control for further tests. They cannot
isolate the provider's resizing or tile layout, and eight independent
layouts do not establish a universal optimum. The rate of desktop video
capture was not a variable in this screenshot diagnostic.

### Optional point-only localization

Use a final argument of `solo` (default) or `owl4b` after the slice cap and
review setting in the offline browser diagnostic. For example, use the same
seed and rotation with `4 off solo` and `4 off owl4b`. Set up the existing
private [SGLang locator](../scripts/x11/owl/engines.md) forward on loopback
port 51282 for the assisted group. Never pool these tracks.

MiniCPM-o still selects the action, its target and when to stop. In the
assisted group a target description replaces the normalized point field.
The existing locator receives that description and a 1600×900 PNG conversion
of the same full 1920×1080 JPEG. It cannot return actions or receive the
judge, task or history from the harness. The model can include visible
labels in its description. The browser image is re-read before input.
If it differs, retire the proposal and end that trial without acting on the
old view. A null location or an unavailable service gives no fallback
coordinates. Pi retains the only input path. A successful lookup merely
returned a point. Use post-session pointer events and the final checked
set to assess execution. This opt-in test does not enable a second model
in the OSWorld operator.

### Paired localization results

[All 64 sessions at 25bef0d](browser-grounding.csv) used eight fresh
layouts × four arms, independent of the earlier review and slice controls.
Each pair used the same request, initial JPEG hash, tool grouping, instruction
policy, four-slice cap, review off, and a six-step budget. Run the command
above twice with the seed and block rotation from each group. The CSV's
zero-based order identifies which track ran first. Each led four blocks.

| Track | First requested / other / outside | Exact | Wrong DONE | First input P50 / P95 (ms) | Session P50 / P95 (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| Direct points | 6 / 10 / 16 | 5/32 | 5 | 847 / 895 | 2712 / 4490 |
| Descriptions + GUI-Owl 4B | 32 / 0 / 0 | 23/32 | 1 | 1237.5 / 1382 | 3401.5 / 7073 |

Five pairs succeeded on both tracks, 18 on the assisted track only and
nine on neither. The assisted track improved the exact set count on all
eight layouts. Across arms 0–3 the direct counts were 3, 0, 1, 1 and the
assisted counts were 8, 1, 8, 6 out of eight each. There were 75 location
requests, all with a returned point, P50 / P95 lookup time 348 / 407 ms.
Independent pointer events placed all 75 presses on one of the two requested
controls. The judge deliberately counts a repeat as a target hit, even when
it reverses a successful change. Five failed assisted sessions changed the
selection five times and exhausted the six steps. Four made only one change.
The direct track recovered one of 26 first misses. The assisted track had
no first misses, so its recovery rate is unknown.

Switching from points to descriptions changes what MiniCPM-o has to
generate. This measures the whole assisted interface. It does not isolate
the locator's standalone accuracy. Repeated arms are correlated, and a
static form with large visible labels cannot predict results on arbitrary
desktops, video, small icons or animated controls. Keep the assisted and
solo results separate.

## Cold-start proposals on a clean desktop

[All 72 sessions](request-probe.csv) used the clean JPEG identified in
the screenshot section, the same patched service, four slices, quiet
sampling and a fresh connection per trial. There were eight requests for
action and four requests to wait without tools, split equally across
English and Chinese. These are independent diagnostic requests. No
assignment or answer from either upstream suite is used.

```sh
node benchmarks/request-probe.cjs clean.jpg 0 12 source
node benchmarks/request-probe.cjs clean.jpg 0 6 interface
node benchmarks/request-probe.cjs clean.jpg 6 6 interface
```

The source control alternated which variant ran first. The interface
control kept the unmodified request fixed, and rotated arms 0, 1, 3, 2
by request index modulo four. Each block ran during VM startup before the
other actor connected. Shared service cache effects remain possible.
The screenshot session allows three units for a first proposal and its
usual reminder after two idle units. All calls received negative dry-run
results, including additional calls in the same unit. 79/79 receipts
were applied. No Pi dispatch, app input, microphone or audio playback.

| Variant | Active with proposal | First proposal decoded as input | Multiple calls | First proposal P50 / P95 ms |
| --- | ---: | ---: | ---: | ---: |
| Source, raw | 7/8 | 2/8 | 6/8 | 559 / 1358 |
| Source, labeled as a complete text request | 4/8 | 1/8 | 3/8 | 1010 / 1523 |
| 0. Grouped pointer, bound instructions | 7/8 | 2/8 | 6/8 | 562 / 1321 |
| 1. Separate pointer tools, bound | 8/8 | 7/8 | 8/8 | 562.5 / 1018 |
| 2. Grouped pointer, slot instructions | 8/8 | 2/8 | 7/8 | 563.5 / 1383 |
| 3. Separate pointer tools, slot instructions | 8/8 | 8/8 | 3/8 | 1093 / 1501 |

P50 is the median and P95 uses nearest rank among requests with a proposal,
measured from session ready, including proposals that failed conversion.
None of the 24 passive sessions emitted a call. In the interface test,
eight first proposals omitted the grouped pointer kind, and four more
failed key conversion even though their names had a standard form.
Splitting the pointer tools changes both schema size and tool names.
Slot instructions replace the full bound wording. Only 3/8 requests in
arm 3 had a proposal in the first unit. All its converted inputs were
clicks. Conversion alone says nothing about target accuracy, authorization
or completion. Keep this control separate from end-to-end measurements.
The label and interface variations do not change operating defaults.

## Where would the click land?

[All 80 first-request trials](desktop-points.csv) used the same isolated
1920×1080 Ubuntu image as the screenshot diagnostics above. We chose 12
visible dock icons before testing, with a 50×50 scoring box centered on
each. Eight were also requested in Chinese in a later block, with different
wording and order. Each request used four fresh patched MiniCPM-o 5.5
sessions. Order within the block was 0, 1, 3, 2 rotated by request index.
Pi checked the first proposal. No input was posted. The actor received the
image and the request only. A separate local comparison counted a hit for
a single left click within the target box, including the left and top edges
and excluding the right and bottom edges. Misses include absent proposals,
rejections and null points. The scoring boxes never enter tool selection,
input conversion, prompts or feedback.

| Arm | Track / interface | English hits | Chinese hits | Multiple calls EN / ZH | Ready to result P50 / P95 ms EN | ZH |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 0 | Solo / grouped | 6/12 | 2/8 | 12 / 8 | 561.5 / 766 | 553 / 579 |
| 1 | Solo / discrete | 8/12 | 5/8 | 7 / 2 | 503 / 580 | 471 / 583 |
| 2 | GUI-Owl 4B / grouped | 12/12 | 6/8 | 2 / 2 | 998 / 1107 | 1063.5 / 1164 |
| 3 | GUI-Owl 4B / discrete | 12/12 | 5/8 | 0 / 0 | 949 / 1061 | 992 / 1384 |

Result time includes Pi validation and optional coordinate lookup with
preconverted PNG. P50 is the median, P95 nearest rank. Both exclude one
missing Chinese proposal in each discrete arm. The denominator there is
7/8 for timing, 8/8 for accuracy. All 111 calls received applied negative
receipts. The assisted track changes the pointer argument to a description
and uses GUI-Owl only for coordinates. Discrete changes both the system
instructions and the tool vocabulary. The Chinese assisted result declined
by one hit. No per-language policy or default change follows from this.
Repeated targets on one static screen are correlated. These are neither
application launches nor measurements of task completion.

To exercise this diagnostic on a clean local desktop, create a JSON array
of request strings only. Do not give the runner a file with labels or
coordinates. With Python 3 and Pillow available, run
`node tests/desktop-points.cjs clean.jpg requests.json 0 6` and then
use offset 6 and count 6 for the remaining English block. The separate
Chinese block used offset 0 and count 8. Both private service forwards
are required. The reference English conversion used Pillow 11.0.0 and
the Chinese conversion used 11.3.0. They were run in guest setup gaps
with no other active inference. The published runner shares its pointer
conversion with the live operator after a refactor. Raw desktop captures
are kept private. To audit the table independently, compare the recorded
points to the boxes and check call counts against applied receipts.

See [visual outcome checks](visible-outcomes.md) for a separate test of
whether screen evidence can challenge an early finish.

### Waiting for a changing screen

[Individual attempts](browser-loading.csv) compare three approaches on
20 fresh, randomly ordered offline Chromium forms. Each asks for two
options. For the first two seconds of page time the form displays a
loading message. This delay is a property of the test page only. Its
clock starts before the actor connects. The agent knows neither the
duration nor when the page changes. The same initial JPEG and request
are used for each group in a fresh page. A DOM judge reads the actual
selection only after shutdown. Success requires exactly the two requested
options. A claim of completion is reported separately.

Use the seed and mode in CSV order, one command per row.

```sh
node tests/browser-options.cjs "$PW" "$SEED" grouped 4 "$MODE" solo loading 6 none
```

* At `ddb0e8d`, `off` and `waitFeedback` alternate which runs first
  within each pair. Both wait 250 ms when the model calls wait. In
  the experimental group, a wait with a competing input and a confirmed
  observation adds one fact to its receipt. Only the wait ran. Choose
  one action based on the current screen. The other calls still get
  their own negative receipts, in proposal order.
* At `ef5a7d3`, `observeWait` uses the original receipts. A passive wait
  requests fresh pixels about every 100 ms plus capture time. It returns
  on two consecutive identical samples different from the initial one,
  or on reaching 15 reads or 1500 ms at a sample boundary. A changed
  scope aborts the read. Neither stability nor a timeout grants an input.
  This condition ran last on all 20 forms. Shared service state and
  ordering can influence the comparison. The later in-flight cancellation
  change at `a68d2ab` was tested separately.
* All three use a single patched MiniCPM-o 5.5 session per attempt,
  grouped tools, Pi validation, four slices, one screenshot per silent
  1000 ms unit and up to six posts. Only a new model call can issue
  another input. No microphone, live feed, semantic hints, GUI-Owl or
  additional decision model. Extra samples stay local. They do not
  imply a 10 Hz model input stream. Official environment timing and
  frozen runs are unchanged.

| Mode | Exact | Correct / wrong DONE | First input before a changed observation | First click on target | First input P50 / P95 ms | Total P50 / P95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| off | 7/20 | 5 / 1 | 18/20 | 5/19 | 1622 / 3817 | 4351 / 4778 |
| waitFeedback | 6/20 | 5 / 1 | 18/20 | 7/19 | 1641 / 3690 | 4291.5 / 4745 |
| observeWait | 7/20 | 4 / 0 | 0/20 | 12/19 | 2735 / 3181 | 4445 / 5711 |

The elapsed clock starts before connecting. One session per group never
issued an input. First input excludes wait and termination and uses 19
attempts per group. The first pointer-down hit is measured independently,
even when a keyboard or scroll action came first. Image change compares
the observation before dispatch with the initial loading JPEG. It cannot
prove whether a transition happened between observation and dispatch.
All 644 calls had applied receipts. Intervals are medians and nearest-rank
P95s. These elapsed times include unsuccessful attempts.

Of the 20 pairs, feedback gained one and lost two versus off. It delivered
20 hints across 25 waits. Passive observation gained four and lost four.
It obtained two matching new samples in all 20 waits, using 216 local
samples total and a median 1376.5 ms per wait. No additional model input
was sent while waiting. In 10 of the 13 passive-observation failures the
actor waited, clicked twice, then produced no candidate for three units
despite one idle reminder. Three correct final states also had that pattern.
Among the 12 first hits, four next clicks missed all options and one
attempt changed unrequested options. Only seven finished with the right
selection. Neither adjustment improved the number of correct final states
on these layouts. Keep both experimental. This does not demonstrate a
general task completion or real-time voice gain.

### Coordinate assistance on the delayed forms

[Separate assisted attempts](browser-loading-owl4b.csv) use the same
20 forms, seed order, passive observation and frozen `ef5a7d3` driver.
Run `node tests/browser-options.cjs "$PW" "$SEED" grouped 4 observeWait owl4b loading 6 none`
with the SGLang GUI-Owl 4B locator forwarded to port 51282. The actor
supplies a description in place of a numerical point. The locator
receives that description and a PNG converted from the actor's JPEG.
It cannot schedule inputs or determine completion. The driver compares
a fresh capture with the source JPEG before allowing a pointer input.

This condition ran after the solo attempts. The input schema, model
outputs, grounding time and elapsed screen time can all change. The
comparison tests the complete interface on previously seen layouts.
It cannot isolate the locator's standalone contribution or predict
results in unseen software.

| Track | Correct final set | Correct / wrong DONE | First pointer hit | All pointer hits | First input P50 / P95 ms | Session P50 / P95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Solo | 7/20 | 4 / 0 | 12/19 | 23/43 | 2735 / 3181 | 4445 / 5711 |
| GUI-Owl 4B | 19/20 | 9 / 0 | 19/19 | 38/38 | 3125.5 / 3885 | 6674 / 7140 |

All seven solo successes remained correct. Twelve additional layouts
succeeded and one failed in both conditions. First input excludes wait
and termination. Solo issued input in 19/20 sessions. The assisted
actor issued input in all 20, including one scroll with no click.
Only attempts with an actual pointer-down enter the hit denominator.
Counting every trial, the first hit rates were 12/20 and 19/20.

All 39 lookups returned a point. The median / nearest-rank P95 lookup
was 340 / 418 ms. On zero-based pair 13 a recheck after scrolling
found different pixels and withheld the click. This ended the trial
with no selection. No stale proposal was replayed. The remaining 38
pointer-downs landed on requested controls. Each of the 19 correct
assisted attempts changed exactly two controls. All 139 calls had
applied receipts.

A correct state did not reliably end the session. Among those 19, the
last post was DONE in nine, WAIT in seven and a click in three. Their
second click started at a median 4060 ms from actor startup. This
conditional timing is neither completion latency nor independent proof
that a write succeeded. Across all 20 pairs, median added session time
was 1767 ms. The assisted actor waited 29 times versus 20 solo waits.
Nine additional waits followed correct selections. The controller
has no access to those labels and cannot terminate on them. Shorter
tail latency and reliable termination still need separate validation.

### One fresh observation after a refused proposal

The opt-in `refresh` browser mode keeps passive waits and adds one
opportunity per session to recover from `scene_changed`. A scoped
provider must explicitly support a new read. The regular Verified
operator has no such permission and still stops after a mismatch.

```sh
node tests/browser-options.cjs "$PW" "$SEED" grouped 4 refresh owl4b loading 6 none
```

After a confirmed local refusal, the actor discards the original proposal.
A changed image must match a second capture on the same isolated page.
Navigation or opening a new page retires the refresh permission. The
driver sends the replacement image on the existing session. It does
not post a synthetic wait, reuse the old point or change the step count.
A new model decision must pass Pi, the receipt fence and another live
image check before submission. An unknown input outcome, cancellation,
an unchanged or unstable image or another stale proposal ends the
opportunity. A refresh uses the existing unit budget and never adds to
the six-post allowance. Select `observeWait` to disable recovery.

[Six diagnostic sessions](browser-refresh.csv) used the driver in
`842104e`, with the working snapshot taken on top of `c1ede17` before
an unrelated robot change landed upstream. Same Mac and patched service,
silent units, four slices, Pi and GUI-Owl 4B for coordinates only.

* First, the previously failed zero-based pair 13 was repeated on
  purpose. The driver refused a stale pointer after scrolling and sent
  one changed screen in the same session. The model chose wait on that
  screen and produced no candidate for three units. No click was posted.
  The original failure stands and the retry also failed. All nine calls
  had applied receipts.
* Five new random layouts then yielded five exact final selections,
  ten hits in ten clicks, one DONE and 38/38 applied receipts. None
  triggered a stale refusal. These five attempts cannot establish that
  the refresh improved accuracy. Only the first session exercised it.
