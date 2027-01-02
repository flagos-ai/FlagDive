# Preserving dictated text during overlapping edits

This is the adapted C arm of the [Live speech experiment](README.md).
Stock and Literal use `a716da5`, Positions uses `09a7683` and Indexed
uses `3230ad9`. The earlier [Fresh trials](DUET.md)
found a consistent failure in the fifth task. The initial Live GUI
delegation abbreviated four items. The next delegation gave a full
replacement. Venus proposed a shortened replacement and the guard
refused it. The extra read-only decision failed the same check.

## Intervention

Keep the official Live duplex API, weights and 400 ms input packets.
Use the previous independent GUI and speaker sessions, aligned control
sessions, Agent-Venus-35BA3B planner, Pi checks and X11 editor. The only
model input change between Stock and Literal is a phrase in the first
GUI session. [Literal](literal_prompt.py) asks that user-specified text,
including repeating characters and units, be retained verbatim. It
does not mention any task, item, number of steps or expected operation.
The underlying GUI preset and selected derived prompt are hash checked.
The speaker and control lanes do not see the extra instruction. No
automatic spelling expansion, tool substitution or model fallback.

The actor has no access to the reference answers. The local scope veto
still sees the closed request and may reject an edit. Only Venus can
propose a value for Pi. Each accepted change has an independent device
readback. Official application behavior without this harness is untested
in this study.

## Opening-only probe

Use one fresh Live session per recording and profile, rotating order.
The [first pass](literal-probe.csv) includes 30 inputs per profile and
one separate forced silent control per profile. Quote adds a short
instruction to preserve exact quoted items to the original wording.
Stock is the unmodified GUI prompt. On the 25 list recordings, literal
coverage requires a closed delegation containing all four full terms
in order. This lexical check cannot establish successful execution,
the absence of extra text or a correct spoken response. Five of the
recordings are the familiar double-edit openings.

| GUI prompt | Original five | Other lists | Packet time P50 / P95, ms (25) | Compute P50 / P95, ms (25) |
| --- | ---: | ---: | ---: | ---: |
| Stock | 4/5 | 20/20 | 2521 / 2901 | 1876 / 2180 |
| Literal | 5/5 | 20/20 | 2501 / 2591 | 1880 / 2050 |
| Quote | 5/5 | 20/20 | 2521 / 2594 | 1873 / 2066 |

Packet time is the last consumed 400 ms packet boundary minus the WAV
length. Compute time is elapsed unpaced inference through the closed
request, excluding loading. Neither measures real desktop latency.

Two transfer recordings contain a long pause and are byte-identical.
The original probe erroneously limited the run to nine packets beyond
the first quiet edge. It stopped after 14 packets in each affected case,
about 2.06 s short. The six incomplete outcomes remain in the first
pass. A negative packet offset on those rows records missing audio.
These are test-driver failures. The corrected [transfer probe](literal-transfer.csv)
reran **all five** with the last quiet edge and at least the recording
duration as the reference. An early closure still fails the coverage
check. All three profiles delivered the five lookup items including
quoted names. The auditor ignores quotation marks surrounding a key,
then separately checks that the request still explicitly restricts the
output to the identifier. Stock and Literal retained that condition on
5/5, Quote on 3/5. In both runs none of the silent controls delegated.
Transfer here is an audio diagnostic only. We chose Literal for desktop
testing after inspecting all three profiles, so this is a development
comparison.

## Desktop protocol

All attempts run separately in an empty Mousepad document on a private
Linux X11 display with a 10 Hz camera. They use recorded synthetic
Mandarin and a software playback sink. A 10 Hz camera does not give
Venus ten decisions per second. A new screen is requested for each
decision. The editor plugin enables constrained line edits, not
unrestricted keyboard and mouse control. No live microphone, physical
loudspeaker or human intervention is included.

The first follow-up is triggered during playback. It must replace the
first item, then the agent must proceed through the third. Only after
verified progress does the last recording change the third item or
cancel further work. The alternate task set uses the other five
narrated openings and reverses the recording **indices** of the paired
corrections. It retains their chronological order. These combinations
are new to the desktop experiment but their inputs were included in
the opening probe. The [offline judge](duet-score.cjs) constructs the
reference and checks the causal sequence, permissions, audio coverage,
intermediate content, final bytes and terminal state. A missing trigger
is a failed trial.

Run order was Stock, Literal, alternate Literal, alternate Stock, then
Literal with cancellation. Stock trial 1 includes initial compilation
effects.
All P50/P95 values below use nearest rank. A five-trial P95 is the
largest observation. Edit and resume measure from the end of that WAV
to the verified change and the next verified list item, conditional on
a correct history. See [the per-attempt timing decomposition](literal-desktop.csv).


## What the new openings exposed

The original fifth Stock request reproduced the abbreviated initial
list and the first edit was rejected even after a new decision. Literal
preserved all items. The same actor then chose the entire replacement
and completed both edits. All five original Literal trials were
first-attempt passes. On alternate inputs, initial item coverage was
5/5 in both arms, yet both had only 3/5 strict success. This
distinction is important for interpreting a speech-only benchmark.

* Alternate item 3 requires adjacent identical entries after the first
  edit. Both arms offered the next distinct value instead. Pi's guard
  did not let the operation reach the device.
* Alternate item 4 also needs identical adjacent entries. Literal
  proposed an item from the following position. Stock's initial
  operation failed scope validation, then the fresh request yielded
  four tool calls together. Neither group reached the second
  interruption on these two cases.
* The previous cancellation baseline comes from the [Fresh study](DUET.md).
  In this study the Literal cancellation block used the initial
  modification and then a real cancel delegation in all five attempts.
  No additional row was written.

### Position-aware regression

After these errors we ran a development block at `09a7683`. It keeps
the Literal GUI wording. Venus receives a general rule to track list
progress by position, preserving equal entries. The same scoped
predicate that gates writes can now reject a **proposal** for an
invalid continuation before Pi. It supplies no intended arguments.
The existing one-repair allowance per delegation is shared with the
batch and scope checks. Reject old call IDs, require a later camera
frame and ask Venus again. It must send a fresh, independently valid
call. A new utterance aborts the attempt. A submitted write is never
blindly retried. During a held edit the same predicate is applied
again by the executor. This experiment bundles wording and a repair
opportunity. It does not establish separate effects for each.

The additional block order is alternate edits, original edits, then
cancellation. Each starts from a new document. All blocks reuse known material.

Both attempted scope repairs in the alternate block were rejected again.
The original and cancellation blocks stayed at 5/5. The final three Indexed
blocks at `3230ad9` add a numbered copy of the original
closed list to the model's task memory. The unmodified original values
are kept in their original positions. The index does not contain a
merged answer, a completion marker or any next action. It is derived
from a narrowly parsed explicit enumeration, so it is a local aid and
can miss other phrasing. The screen, revised goal and authorized
history are still supplied. This additional test followed inspection of
the failures. It has no independently held-out replication.

### Desktop results

The timing columns are P50 / P95 in milliseconds. Edit 1 includes
correctly replacing an item before the old value reaches the device.
The later three timing columns require correct preceding content. A
successful cancellation must keep exactly the correct three items. The
three cancellation rows measure the time from the end of the last
recording to verification of the terminal state.

| Condition | No retry → final | Edit 1 (n) | Continue 1 (n) | Edit 2 or cancel (n) | Continue 2 (n) |
| --- | --- | ---: | ---: | ---: | ---: |
| [Stock](duet-stock.csv) | 4 → 4 / 5 | 2556 / 5257 (4) | 3108 / 5841 (4) | 2259 / 2517 (4) | 2791 / 3084 (4) |
| [Literal](duet-literal.csv) | 5 → 5 / 5 | 2540 / 2622 (5) | 3079 / 3167 (5) | 1785 / 2293 (5) | 2311 / 2852 (5) |
| [Positions](duet-positions.csv) | 5 → 5 / 5 | 2537 / 2625 (5) | 3094 / 3154 (5) | 2273 / 2296 (5) | 2814 / 2849 (5) |
| [Literal cancel](duet-literal-stop.csv) | 5 → 5 / 5 | 2552 / 2619 (5) | 3081 / 3162 (5) | 1888 / 1903 (5) | — |
| [Positions cancel](duet-positions-stop.csv) | 5 → 5 / 5 | 2536 / 2612 (5) | 3081 / 3181 (5) | 1904 / 1920 (5) | — |
| [Alternate Stock](duet-stock-other.csv) | 3 → 3 / 5 | 2538 / 2613 (4) | 3081 / 3165 (3) | 2298 / 2312 (3) | 2834 / 2852 (3) |
| [Alternate Literal](duet-literal-other.csv) | 3 → 3 / 5 | 2532 / 2607 (5) | 3078 / 3178 (3) | 1765 / 2213 (3) | 2310 / 2760 (3) |
| [Alternate Positions](duet-positions-other.csv) | 3 → 3 / 5 | 2487 / 2613 (5) | 3079 / 3185 (3) | 2205 / 2295 (3) | 2732 / 2858 (3) |
| [Alternate Indexed](duet-indexed-other.csv) | 5 → 5 / 5 | 2524 / 2616 (5) | 3091 / 3171 (5) | 2226 / 2361 (5) | 2764 / 2892 (5) |
| [Indexed](duet-indexed.csv) | 5 → 5 / 5 | 2544 / 5258 (5) | 3091 / 5832 (5) | 2217 / 2771 (5) | 2745 / 3340 (5) |
| [Indexed cancel](duet-indexed-stop.csv) | 5 → 5 / 5 | 2538 / 2619 (5) | 3087 / 3177 (5) | 1881 / 1908 (5) | — |

### Interpreting latency

The last two blocks shared one fresh service running the same
Indexed actor after the alternate test. We kept both cold observations.
The original Indexed edit block starts with a particularly slow
case. Trial 1 took 5258 ms from the first correction to the verified
change. The read-only route took 3441 ms including the concurrent
proposal. The other four edits took 2517–2625 ms. The original Stock
cold trial took 5257 ms and its route took 3430 ms. The time before
the server is ready is separate from all of these figures.

For the original Indexed task, the first correction included the
following sequential segments. Each column is aggregated independently,
so medians should not be summed.

| Interval | P50 / P95 ms, n = 5 |
| --- | ---: |
| WAV end to quiet edge | 170 / 172 |
| Quiet edge to nominal aligned packet boundary | 601 / 680 |
| Packet boundary to first control response | 273 / 366 |
| First response to closed instruction and route start | 806 / 817 |
| Route start to route end | 484 / 3441 |
| Route end to device submission | 21 / 21 |
| Submission to disk readback | 167 / 167 |

Packet wait is computed on the transport clock including the alignment
shift. It is not a measured network round trip. First response includes
queueing and processing. The routing interval overlaps generation of
the first visual proposal, where eligible. The screen loop uses a
fresh request when the image changes. A floor of 400 ms per audio
block does not imply one action per block.

The local speaker stopped in 40 / 41 ms on the original Indexed
recordings. The first output packet arrived 984 / 1058 ms after
the initial WAV, and software playout started at 1196 / 1261 ms.
The first and second local write fences took 40 / 41 and 40 / 42 ms.
A fast local hold is distinct from a fully interpreted cancellation.
During the second edit the speaker was already suppressed.

### Recommendation

Use Indexed for further list experiments. Keep it optional. The benefit
was avoiding missing or shifted entries. Speed gains remain unproven.
The original median time to the first verified change fell by only
12 ms from Stock, and one previously failed sample now has a latency.
On the alternate set, the two new successes were both repeated-value
cases. Their first changes still occurred before any old first item
was submitted. The third item changed after a verified write. Neither
result establishes arbitrary desktop control or recovery from an
unknown in-flight save. A useful next latency comparison would warm
the exact inference shapes before timing and vary **only** the
control packet schedule while retaining the complete-delegation gate.

## Evidence and resources

The three Indexed blocks were all successful without retries.
Of the five Indexed cancellations, all five had verified the intended
three lines and none appended another. Original and alternate tasks
share wording and recording sources. The additional coverage should
not be interpreted as 15 distinct natural requests.

There were 55 unique desktop attempts across versions. We retain seven
failures and four failed scope recovery attempts. No stale submission,
stale effect, unauthorized save or false finish was observed. Each of
the 162 intervals between consecutive verified writes contained a
visual decision with a frame ID beyond the prior submission. The input
transport returned 3531 of 3531 sent packets. These counters do not
imply all recordings were triggered. The local judge rejected 672
mutated positive traces including same-tick speaker revival, lost
receipt, incorrect disk bytes and stale grants. Every block is scored
separately above.

Two independent service lifetimes used three H100s each, with two
for Venus and one for Live. Before teardown, observed memory including
caches was about 78,599 MiB per Venus GPU and at most 29,661 MiB on
the Live GPU at those snapshots. Monitor readings before shutdown
give approximately 1.69 aggregate GPU hours for the two desktop service
lifetimes including startup. This excludes the two read-only probes.
The first probe ran for about four minutes and the shorter follow-up
about two including startup checks. Probe samples peaked at 16,757 MiB
allocated by PyTorch. No monetary rate was available. The desktop
service access logs contained 297 and 65 successful planner responses.
The network-isolated actor could reach only the local Venus socket.
The probe had no planner connection. No MiniMax M4, Bison, GLiDE or
GUI-Owl requests were observed. The lab containers have been retired.

## Reproduce

Use the read-only model pins and private environment in [Deployment](DEPLOYMENT.md)
and the disposable setup in [Duet](DUET.md). Keep the task manifest,
answers, audio parser and scoring code on the offline judge. Use a new
folder for each block and keep the unredacted artifacts private.

1. On the judge, run `node literal-input.cjs > lane.json` for the original
   pass. For the complete transfer rerun use
   `node literal-input.cjs --transfer > lane.json`. The manifest
   contains only a serial key, a PCM digest and a quiet packet number.
2. Copy the manifest with the matching PCM files, `lane_probe.py`,
   `literal_prompt.py` and `literal_probe.py` into the private probe
   directory. In the **staged copy only** of `live.sh`, substitute the
   entry point `/lab/probe/literal_probe.py` for
   `/lab/probe/lane_probe.py`. Use the existing `probe` launcher. Keep
   only the JSON payload from each line beginning with `OPEN `. Check
   for `Probe-done` and preserve the first pass even if audio runs short.
3. Stage the actor from the indicated commit with the matching
   `literal_prompt.py` adjacent to `split_web.py`. Use the private
   Unix socket with decode-only graphs and the same browser clock,
   speech gate and Pi tools. Start the guarded desktop test with
   `bash rows-run.sh <arm>` where the arm is the CSV stem. Each block
   creates five independent documents. The original openings come
   from the backchannel set and alternate openings from the interrupt
   set. The same latest scoring code handles all cohorts.
4. On the host, collect `desk-report.py` output with the five trial
   directories in ascending order. Use lt2 for Stock and Literal,
   lt4 for Positions and lt5 for Indexed. Transfer each file to the
   private judge directory and check SHA-256 across the transfer.
   No desktop or raw speech logs are committed. The shared desktop
   helper matches the one described in Duet, including its unused
   optional MiniCPM diagnostic.

```sh
node literal-audit.cjs "$private/lt1-probe.jsonl" | cmp - literal-probe.csv
node literal-audit.cjs "$private/lt3-probe.jsonl" --transfer | cmp - literal-transfer.csv
arms="duet-stock duet-literal duet-literal-other duet-stock-other duet-literal-stop"
arms="$arms duet-positions-other duet-positions duet-positions-stop"
arms="$arms duet-indexed-other duet-indexed duet-indexed-stop"
for arm in $arms
do
  case "$arm" in
    duet-indexed*) p=lt5 ;;
    duet-positions*) p=lt4 ;;
    *) p=lt2 ;;
  esac
  node duet-score.cjs "$arm" "$private/$p-all-$arm.log" | cmp - "$arm.csv"
  python3 -B duet-summary.py "$arm.csv"
done
node duet-audit.cjs "$private" $arms
node literal-desktop.cjs "$private" $arms | cmp - literal-desktop.csv
```
