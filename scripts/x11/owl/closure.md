# Realtime tool feedback and task closure

[Per-trial execution](closure-trials.csv) · [Event traces](closure-events.csv) · [Speech and timing audit](closure-review.csv) · [Earlier comparison](stability.md) · [Setup](../README.md)

## Scope

The first pass uses [1893748](https://github.com/flagos-ai/FlagDive/commit/1893748). MiniCPM-o 5.5 was the only decision model. The two GUI-Owl 4B workers only located a model-specified click target. Five selections in Chromium and five transfers of a visible code into Mousepad per worker used alternating order on an isolated X11 desktop. Each session received one prerecorded Mandarin command without a text hint, retry playback, AX, OCR, DOM, planner or M4. Each call went through Pi. No generated text was parsed into actions. The judge had no feedback path into the session.

- The previous full run (`u`) used 80ad1b6. The intermediate selection-only follow-up (`v`) removed prose for a local click change. It exposed a different echo source, the pre-speech-end refusal. The first pass (`z`) has 20 fresh sessions. The first-pass selection subset is part of these 20. A subsequent SGLang-only run (`h`) used all ten inputs again. The timing audit also includes 12 separate development probes, described below.
- The first-pass Omni profile requests a speech threshold of 0.9 instead of inheriting 0.3. Normal speech is still possible. The change is session-local and leaves the shared service and its weights untouched. The model still gets ten video slots per 1000 ms unit. Only the input receipt format changed. The audit uses original model transcript events. An early refusal has a short Chinese reason. A visible local change or a dispatched save carries a conditional completion hint. Neither means that the task passed.
- After consumption of such a result, a stalled session can request a fresh decision after two elapsed media seconds instead of three. It shares the existing one-shot budget with ordinary receipts and retains the same generation, view, focus, queue and freshness checks. No new tool, timer loop, remote worker, or automatic finish was added. The unchanged deadline includes a drain for pending tool results.

The SGLang follow-up [366e9bd](https://github.com/flagos-ai/FlagDive/commit/366e9bd) restores the service speech threshold, gives brief reasons for rejected inputs and requests a conditional review after one idle media unit. After the native finish was accepted, the 1000 ms path waits for the last submitted unit before sending more silence. If it missed the result, the next full unit still runs. During application work the media clock remains continuous. Consumption, stream drain, observation and grading requirements are unchanged. No service restart or new dependency was needed.

## Scoring

Verified requires exact final pixels or saved bytes, the corresponding observed inputs including a save for transfers, and a clean stream. The independent judge runs after revoking the input grant. Verified + finish additionally requires an accepted model verification request. An oral claim, a matching coordinate or a successful dispatch alone earns no such credit. The first-hit denominator includes all sessions.

Times are median milliseconds relative to the end of the command unless indicated. Submit and observation include sessions with posted input. Selection and save refer to the first correctly targeted click and the save submission on successful transfers. End includes unsuccessful sessions with a completed utterance and protocol drain, excluding independent judging. A missing request does not contribute a zero to the request latency. Event IDs are local ordinals. Negative proposal gaps mean an action was proposed before consumption of the preceding result.

One first-pass SGLang attempt failed during pre-roll. It counts against the ten attempts. It has no speech-relative timings, no model proposal and zero accepted frames out of five. Its absence of speech is not evidence of successful echo suppression. All other runs have speech end timestamps. No failed attempt was replaced. The same materials were used for development, so these repetitions are regressions, not a holdout evaluation.

## Matched tasks

| Worker | Build | First hit | Selection | Saved transfer | Exact | Verified | Verified + finish |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | Before | 7/10 | 5/5 | 2/5 | 7/10 | 7/10 | 6/10 |
| Transformers | First pass | 9/10 | 5/5 | 4/5 | 9/10 | 9/10 | 9/10 |
| SGLang | Before | 10/10 | 5/5 | 5/5 | 10/10 | 10/10 | 9/10 |
| SGLang | First pass | 7/10 | 3/5 | 4/5 | 7/10 | 7/10 | 7/10 |
| SGLang | Final | 9/10 | 4/5 | 5/5 | 10/10 | 9/10 | 9/10 |

| Worker | Build | Submit | Observation | Selection | Save | End |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | Before | 2633 | 3461 | 2732 | 14657 | 7276 |
| Transformers | First pass | 2587 | 3403 | 2470 | 4176 | 7098 |
| SGLang | Before | 1780.5 | 2510.5 | 1706 | 3314 | 6181 |
| SGLang | First pass | 1756 | 2537.5 | 1709 | 4839 | 10097 |
| SGLang | Final | 1764.5 | 2503 | 1666 | 3291 | 5125 |

| Worker | Decoded FPS | Frames accepted | Receipts consumed | Click hits / posted | Locator P50 (ms) | Refusals | Focus markers | Focus-only clicks | RTC holds | Late finishes retired |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Transformers | 9.943 | 1800/1800 | 30/30 | 9/9 | 1460.5 | 4 | 0 | 0 | 0 | 0 |
| SGLang | 9.96 | 1830/1835 | 31/31 | 7/8 | 683 | 7 | 2 | 0 | 0 | 0 |
| SGLang final | 9.964 | 1423/1433 | 28/28 | 9/10 | 653.0 | 1 | 0 | 0 | 1 | 0 |

## Closure and speech

Echo is a per-session flag based on reviewing joined audio transcript deltas for repeated receipt wording and status fields, including the former click instruction, early speech refusal, new short reasons and raw tool field names. Normal progress narration and spoken claims of completion count as speech, not receipt echoes. This checks model transcripts, not speaker playback or paraphrase equivalence. Request refers to an accepted verification request. Last observation is the final posted action readback, not a disk timestamp. See the timing audit for the proposal associated with that request, server consumption and final exit.

| Worker | Batch | Verified | Verified + finish | Echo | Speech | Request | Last observation to request | Request to end | End | Max end |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| sglang | Previous | 10/10 | 9/10 | 1/10 | 10/10 | 3971 | 663 | 2069 | 6181 | 22052 |
| sglang | First pass | 7/10 | 7/10 | 0/10 | 5/10 | 3510 | 610 | 2064 | 10097 | 20040 |
| sglang | Final | 9/10 | 9/10 | 0/10 | 10/10 | 3931 | 650 | 1205 | 5125 | 7130 |
| sglang | Earlier selection only | 5/5 | 5/5 | 3/5 | 5/5 | 9095 | 5343 | 2085 | 11163 | 11201 |
| sglang | First pass selection only | 3/5 | 3/5 | 0/5 | 0/5 | 3084 | 605 | 2021 | 5130.5 | 15159 |
| sglang | Final selection only | 4/5 | 4/5 | 0/5 | 5/5 | 3124 | 653.5 | 1135 | 4271 | 5195 |
| transformers | Previous | 7/10 | 6/10 | 1/10 | 10/10 | 5110.5 | 1216 | 2128 | 7276 | 40068 |
| transformers | First pass | 9/10 | 9/10 | 0/10 | 7/10 | 4607 | 824 | 2021 | 7098 | 20035 |
| transformers | Earlier selection only | 5/5 | 5/5 | 1/5 | 5/5 | 7978 | 4602 | 2380 | 10380 | 11420 |
| transformers | First pass selection only | 5/5 | 5/5 | 0/5 | 2/5 | 4101 | 824 | 2021 | 6122 | 9120 |

## Findings

The final SGLang pass had exact outcomes in all ten sessions and nine verified completions. All ten had ordinary speech and none showed the tracked receipt echoes. Across the eight inputs with a verified finish in both the earlier full SGLang run and the final run, request-to-exit fell in **8/8** with a median paired reduction of **860 ms**. Median speech-end-to-exit on those same eight fell from 6113 to 5144.5 ms, with five faster. Last-observation-to-request had a paired median increase of 192 ms. The clearest improvement was in teardown. The measurements do not establish faster decision making.

All five final transfers saved the expected bytes. All five edit proposals preceded server consumption of the focus receipt. They demonstrate safe queued execution in these trials. They cannot establish reliable new decisions after a rejected action. No speech-time refusal occurred in the final group. The sample cannot establish that every refusal will recover.

In final pick66 the desktop received the click and the judge found the correct selected row. Outstanding video acknowledgments triggered backpressure, followed by an RTC pacing failure before post-click observation. The unobserved click is excluded from hit credit. Its effect is absent from the review fields. No finish was requested. The terminal wait had not started. The 2940 ms failure contributes to the all-session end median. The other nine each waited on one final full unit. All 28 submitted tool results were consumed. The aborted click produced no tool result. M4 and planner counters remained zero.

## First-pass failures

In the first pass, no tracked receipt echo was detected. One trial failed before receiving the command. Three SGLang attempts failed.

- In pick63 an early click was refused. Its receipt was consumed 1059 ms before the end of the recording. The response was cancelled immediately afterward. A speech-boundary marker at +919 ms produced no new proposal. No locator was invoked.
- In copy64 a masked frame during focus change invalidated a queued edit. Saving without an observed edit was rejected. The server consumed all three results, but the model did not request another edit. In contrast, copy66 recovered after a click with no effect and a refused save. A new click, edit and save were followed by verification. Its earlier rejected finish is excluded from the accepted proposal timing.
- In pick65 the RTC data channel failed 480 ms into the silent lead-in. No task audio or input action was sent. In the Transformers arm, copy63 failed before posting a click. The client retired the dependent edit and save and the model did not try again.

## Development probes excluded from both passes

Codes in the audit are w (silent prompt), y (listen hold), q (retry code), j (short reason) and k (threshold plus conditional check). All used the first selection and transfer materials only. The silent prompt also tested both workers. The listen hold forced the speech slot to listen during the trial. Retry code used a compact English retry state. Short reason used a brief Chinese speech refusal. The last probe added both the threshold and a conditional review hint. These diagnostics helped select settings and cannot isolate individual causal effects.

| Pilot | Engine | Verified | With finish | Echo | Spoke | Selection end | Transfer end |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Silent prompt | sglang | 2/2 | 0/2 | 0/2 | 2/2 | 20124 | 20041 |
| Silent prompt | transformers | 0/2 | 0/2 | 0/2 | 1/2 | 15350 | 19035 |
| Listen hold | sglang | 1/2 | 1/2 | 0/2 | 0/2 | 15082 | 6058 |
| Retry code | sglang | 1/2 | 0/2 | 0/2 | 1/2 | 15164 | 20105 |
| Short reason | sglang | 2/2 | 1/2 | 0/2 | 2/2 | 10175 | 20079 |
| Threshold + conditional check | sglang | 2/2 | 2/2 | 0/2 | 1/2 | 6141 | 11075 |
