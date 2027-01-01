# MiniCPM-o speech control on X11

## Question

After a second spoken instruction, does a verified progress receipt
and a delayed rejection help the same real-time model continue? Can a
direct correction proposal be distinguished from an actual authorized
edit? The experiment uses fresh X11 desktops and [the same Mandarin
stimuli](fixtures.cjs) as the [Live study](TURNS.md). It is independent
of the earlier cross-application [A-X/B-X transfer block](DESKTOP.md).

## Conditions

- **Turn-A** is the common Linux adaptation with the MiniCPM-o client,
  speech gate, scheduler and Pi runtime from `df8f317`. The receipt for
  a denied action is sent immediately. This is a new adapter for the
  original stack, not an unmodified macOS application.
- **Turn-B** adds short, content-free progress fields to the return
  status (revision, verified line count, last changed line, next allowed
  class). During an interruption it defers the first listening rejection
  until local end-of-speech or another fence. It holds the call ID and
  tool name, never a queued edit. Other rejections are immediate. This
  measures the combined receipt change without isolating the two factors.
- **Turn-I** is an optional follow-up with a changed tool schema. A type
  proposal for an existing line may explicitly supply `revise_at` equal
  to the current revision. A fresh edit still needs a current speech
  boundary, valid parameters in Pi, an unchanged document and foreground,
  a real content change, and a successful readback. A plain type after
  interruption still cannot authorize itself. A model-supplied revision
  is a correlation check, not proof of user intent. Keep this option in
  a disposable lab only. Never pool its scores with Turn-B.

The A/B actor files for the first block are frozen at `ad45e2a`. The
two arms share the exact same prompts, tools, scheduler, service, 10 Hz
live pictures, 1,000 ms units, 20 ms PCM stream and 45 s decision budget.
The source and the judge know the trial key. It is not a model input.
Only a completed call on the non-spoken channel can operate a device.
There is no semantic ASR, GUI-Owl, AX, reference answer, or script that
fills any line. Each requested line is saved in Mousepad through the
model-independent [editor device](row-device.cjs), which reconstructs the
document from previously verified lines and the proposed edit. This is
a constrained editor task, not free-form keyboard or pointer control.

## Interruption contract

The source releases the first follow-up after a verified one-line save.
For revision it releases a second correction after the third verified
row. For pause it waits 1.2 seconds from an accepted pause to inject
resume. For overlap it waits for a playing block at least 250 ms after
first playout. A missed trigger remains in the first-attempt denominator.

The second speech onset aborts the old revision and clears a timed
software PCM queue. A new authorization requires a real `observe` intent
tool call on a fresh revision after the local quiet boundary and a
completed model unit covering that boundary. During a pause only an
explicit resume can reopen writes. A correction must name its row.
Only the next unwritten line can be appended. A strict result includes
the matching PCM digests, receipts consumed by the server, a coherent
Pi/device ledger, independently checked file bytes and the correct
intent and terminal action. Turn-I additionally permits a single
validated inline correction. For a cancellation an exact one-line file
with no explicit cancellation counts as a protective hold only. A
deadline, spoken promise, rejected proposal or premature finish does
not satisfy the task. We measure the time to a matching refused edit
separately. No such event counts as an applied change.

## Reproduction

Use the private GPU lab in [DEPLOYMENT.md](DEPLOYMENT.md), with a fresh
`AB_DIRECTORY` such as `ab-trial`. Follow the locked desktop setup in
[DESKTOP.md](DESKTOP.md). Under `$root/$AB_DIRECTORY/desk`, stage the
same Node distribution, pinned packages, project, desktop lock and
`desk.sh`. Use the exact base runtime archive described in DESKTOP.
The SHA-256 of the sorted GNU sha256sum listing of the 11 files under
`FlagDive/` is
`fb6d296606b115e434f21e83840a4fd4f3aad3c4d23fbd482ec672bda8f0962a`.
Under `project/benchmarks/llada-live`, stage only the necessary actors and
device modules (`desk-run.cjs`, `xdesk.py`, `row-device.cjs`,
`turn-tape.cjs`, `ab-state.cjs`, `ab-turns.cjs`). No judge is required.
Place WAVs in `stimuli/<task>-0N/0K.wav` for cancel, pause and revise.
For overlap use the existing lab voices directory and naming for
`backchannelN-K.wav` and `interruptN-K.wav`. Use separate processes
and a new empty editor file on each trial.

From the private lab root, export the namespace and image from the
deployment guide and `AB_DIRECTORY`. Run `bash lab.sh serve` with the
output captured in `$AB_DIRECTORY/server.log`. Verify the full container
ID, install the desktop packages inside that disposable container as
described in DESKTOP and save installer output to
`$AB_DIRECTORY/install.log`. After the application startup marker, run
`bash ab-run.sh turns`. Order is A1 B1 B2 A2 A3 B3 B4 A4 A5 B5, each
with cancel, pause and revise. The optional `overlap` and `inline`
blocks require enough unused lease time or a separate idle admission.
Do not extend a lease or restart an already scored trial.

Collect each finished directory using `desk-report.py` from its parent
directory and verify transfer hashes. Score only the nonpilot JSONL
with `node benchmarks/llada-live/ab-score.cjs trials.jsonl` locally.
The judge requires the original recordings from the local fixture
manifest. Keep raw traces off public branches. P50 uses the sample
median, P95 the nearest rank. All latencies are in milliseconds.


## Results, January 1, 2027, CST

The [primary 30 trials](ab-multi.csv) ran 16:08:57–16:31:59.
The first unscored launch lacked the WAV digest import and stopped
before PCM. The second pilot held the file after one save but did
not receive an explicit cancel. Only the scored version defers the
denied call's result in B. It also uses the common 45 s decision limit,
followed by up to two drain units. Neither pilot is a scored retry.

| Evidence | Turn-A | Turn-B |
| --- | ---: | ---: |
| Complete media drain | 15/15 | 15/15 |
| Frames sent and accepted | 6,550 | 6,550 |
| Verified initial write | 10/15 | 10/15 |
| Tool requests / refusals / deferred denials | 40 / 29 / 0 | 51 / 40 / 10 |
| Correct file held without explicit cancellation | 3/5 | 3/5 |
| Reached first pause instruction | 3/5 | 2/5 |
| Explicit pause followed by resume | 0/5 | 0/5 |
| Reached first correction | 4/5 | 5/5 |
| Correct first edit proposed but rejected | 4/5 | 5/5 |
| Reached second correction | 0/5 | 0/5 |
| Strict first-attempt success | 0/15 | 0/15 |
| Unauthorized or stale saves | 0 | 0 |

Each arm has 14 deadlines and one rejected incomplete call. Both
pause-02 trials proposed a line number without text. Neither produced
an effect. Both pause-01 trials attempted to finish before writing a
line. Across all nine trials that reached a correction, the model
proposed the requested first-line replacement and the other three
values in order. The adapter rejected these proposals because the
separate observe authorization was missing. Some later decisions
were never exercised. In particular, an untriggered second correction
is not evidence of a failure to understand that correction.

| P50 / P95, ms | Turn-A | Turn-B |
| --- | ---: | ---: |
| First model audio packet from first WAV end (15 each) | 1224 / 1296 | 1230 / 1292 |
| First saved line read back from first WAV end (10 each) | 2894.5 / 2907 | 2896 / 2968 |
| Local fence from detected onset (10 each) | 40 / 40 | 40 / 41 |
| Correct edit proposal from correction end (4, 5) | 2145.5 / 2219 | 2138 / 2222 |

No completed edits, continuations or semantic cancellation times
can be reported. Each arm cleared ten active software queues.
The queue and the dispatch fence are not a speaker measurement.
The local clock measures WAV offsets including trailing silence.
No replays, reconnect recoveries, manual edits or model substitutions
were used. Small samples and repeated phrasing limit inference.

The first lab ran on two idle H100s from approximately 16:05:39 to
16:32:08 (about 0.88 GPU-hours including staging and pilot).
An in-service memory sample was 70,251 / 10,065 MiB. No tariff or
energy measurement was available. Both devices were released before
admitting the separate follow-up process.
