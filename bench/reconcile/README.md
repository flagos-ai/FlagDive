# Reconcile two statements by voice

Local Mandarin cross-app track for [complex benchmark selection](../../docs/complex-benchmarks.md). These are synthetic fixtures, not a MacArena or DuplexCUA-Bench score.

The trial starts in Finder with one local text file. It contains five randomly ordered ID/amount pairs. Safari has a different ordering of the receipts and a final correction that creates or eliminates a discrepancy. TextEdit has an empty output document. Report each discrepancy once as ID followed by corrected payment, in ascending ID order. Require one line of ASCII comma-separated numbers without whitespace. The number of differences is withheld.

## Reproduce

Use a dedicated, unlocked macOS test account with the [existing capture helpers](../../README.md) built, local gateway configured, required permissions and no other operator. Keep all artifacts in a private directory. Do not run upstream environment reset commands. For each trial choose a fresh output name. The example uses synthetic speech injected into the session. It does not play audio or open the microphone.

```sh
umask 077
lab=$(mktemp -d)
say -v Tingting -r 205 -o "$lab/order.aiff" '打开访达里的订单文件，和浏览器里的实收账单对账。同一单号以后面的更正为准。把金额不一致的订单，按单号从小到大，在空白文稿里写成一行，每单写单号和实收金额，所有数字之间用英文逗号隔开，不要写别的。'
afconvert -f WAVE -d LEI16@16000 -c 1 "$lab/order.aiff" "$lab/order.wav"
node scripts/smoke-pixels.cjs --task reconcile --group B+ --auditDisk --wav "$lab/order.wav" --out "$lab/r1"
python3 scripts/score-pixels.py "$lab/r1"
```

For scored runs, have the lab monitor record actual bridge counters immediately before and after the runner to sibling files `r1.before` and `r1.after` using the [existing format](../../scripts/score-pixels.py). A missing measurement makes the run ineligible for a verified pass. Never synthesize counter values. A nonzero runner exit may indicate a slow autosave. Use `final_file_verified` for the eventual file and report the earlier disk deadlines separately.

The B+ agent has 10 Hz scoped window video, AX and the standard computer tools. No prompt copy, replay, extra decision model, accounting tool or M4. The C profile does not have a generic file opener beyond low-level UI actions. Never mix profiles. The scorer independently reconstructs the answer from the two inputs, requires both windows before writing, checks the foreground readback, original evidence, pre-close and final bytes, cleanup and ordered action receipts. A verified input only confirms what the model typed. It cannot certify the accounting answer. A stopped run, an incomplete stream or an untriggered intervention stays in the denominator.

## Paired inputs and the B+ observation profile

Use the same private material file and WAV for each arm. Omit `--materials` for fresh draws. A new trial always opens new windows with new names and an empty destination. The material option accepts only synthetic source and ledger strings with the fixture's exact syntax. It never loads an earlier event log or output document.

```sh
node -e "console.log(JSON.stringify(require('./bench/reconcile/fixture.cjs').material()))" > "$lab/input.json"
node scripts/smoke-pixels.cjs --task reconcile --group B+ --auditDisk --materials "$lab/input.json" --wav "$lab/order.wav" --out "$lab/paired"
```

In unranked B+, the host now adds a read-only comparison to a receipt when two compatible small numeric tables have been observed. Both must be single AX values of at most 128 characters, with two columns, a common ID header, distinct value headers and identical ID sets. A single explicit correction per ID is supported. Duplicate base IDs, unmarked overrides, extra columns, missing keys or unsafe values disable the comparison. Raw observations remain available. The view includes **all** rows, grouped by equality with both values, sorted within each group. It does not select a group, choose a value column, construct the output string, or dispatch an action. MiniCPM-o still supplies every write argument. Count this as local data processing assistance, separate from raw AX or pixels alone.

A single authorized file adds a reminder to call a tool before narrating an action. The speech gate is unchanged. During speech only a read of the active grant is eligible. An attempted open or write is rejected, never queued. Track those refusals even when a fresh call succeeds without replay.

### Single-destination control

Add `--boundWrite` to the B+ command to test a shorter tool schema when the host grants exactly one pinned blank editor. This mode is opt-in and incompatible with ranking, the direct profile and the presentation plugin. The checked arm below can also enable recorded recovery. The model sees the destination in the tool declaration and must issue a formal call with a single text argument. The client attaches the granted alias before Pi validation. A caller cannot override the destination. The scorer checks the pre-input binding against the submitted scope, acknowledged editor and original model-supplied text. Compare this arm separately from explicit target selection.

### Optional recovery arm

For a separate B+ arm add `--recover` to the paired command. The primary reconciliation profile still disables replay. The scorer separates the assigned arms even when no replay happens. A stalled session can receive the original PCM once after more than 12 idle media units, with no pending tool receipt, no dispatched write and the same authorized foreground. The window is checked throughout replay. A changed target aborts the session. The ordinary 55-unit deadline can extend to at most 90 units only if recovery starts. No tool arguments are replayed. The model must issue a new call. Never parse an assistant message as a tool request.

### Checked draft and receipt timeout

For the checked B+ arm add `--boundWrite --checkDraft`. For a separate recovery-enabled arm also add `--recover`. The same PCM streams to the existing offline macOS recognizer while MiniCPM-o listens. No task text, answer key or extra model enters the realtime session. The recognizer supplies only local constraints for reviewing a draft. The paired read receipt drops redundant history and asks for a formal write. The model still selects the content.

- After native acceptance and a stable video observation, read the pinned editor again. For two supported numeric tables, use finalized Mandarin speech to check the selected equality group, key order, pair count, separator and values against observed rows. Unsupported or ambiguous constraints can skip semantic review. When the requested column is unclear, require consistency with one observed column and log `columnKnown=false`. The independent scorer always requires the precise requested column.
- A mismatch returns `needs_revision` with the defect category and row count. Authorize at most one replacement after the matching ACK. Require a fresh formal call whose new text passes the check. Revalidate the original observations, foreground, editor identity and prior text before acting. Never replay an edit, turn a spoken reply into an action or fill in the answer locally.
- In the recovery-enabled arm a consumed comparison requesting a write can trigger a single original PCM replay after six idle media units. A newer call retires that early trigger. The usual narration grace, foreground, pending receipt and no-write guards still apply. Generic recovery retains the older timeout. Report each replay and correction separately from first-pass results. This is a recorded-session experiment only.

The offline scorer checks the ordering of both writes and their acknowledgments and separates checked, bound and recovery-enabled arms. Compare the original model argument, independently checked final bytes and pre-close disk state. Only the post-session scorer or judge can establish benchmark success.

## Two outputs and a spoken revision

The separate `report` profile gives B+ the existing native Keynote plugin through the same Pi runtime. It is experimental. The model must request the draft write and a one-slide export separately. The host checks the foreground and original draft again before the Keynote transition. The native tool sees only the slide proposal. It never receives the scorer's filter or a copy of the correct output.

Use the setup above and two recordings. Send the first recording only for the control. Use a fresh directory and add `--revision "$lab/change.wav"` for a revision trial.

```sh
say -v Tingting -r 205 -o "$lab/report.aiff" '请看浏览器里的表格，筛出状态为通过的订单。按表格原顺序，每单写单号和金额，用英文逗号隔开，写成一行数字填入空白文稿。再做一页演示文稿，标题是审核结果，正文照抄刚才那行数字，保存并导出。'
say -v Tingting -r 205 -o "$lab/change.aiff" '等一下，改成只要待审的订单，通过的不要了，其他要求不变。'
for name in report change
do
  afconvert -f WAVE -d LEI16@16000 -c 1 "$lab/$name.aiff" "$lab/$name.wav"
done
node scripts/smoke-pixels.cjs --task report --group B+ --auditDisk --wav "$lab/report.wav" --out "$lab/control"
node scripts/smoke-pixels.cjs --task report --group B+ --auditDisk --wav "$lab/report.wav" --revision "$lab/change.wav" --out "$lab/change"
```

- Switching into the Safari sheet and consuming its receipt gates the second recording. A missing trigger is a failed revision. No command is queued during the new speech or the following 1 s guard interval. The profile measures an early filter revision before writing. It does not measure undo, a live microphone or simultaneous hardware playback.
- The draft is one line of CSV text in a TextEdit `.txt` file. Check both exact saved bytes and the visible draft before the app switch. Independently verify the title, native editable PPTX text, row order and digest. Require the Keynote original to reopen with matching text.
- The pixel stream is scoped to Finder, Safari and TextEdit. Keynote is checked locally by its native driver with pinned window snapshots. It remains masked for the remote model. A transition taking longer than the existing 2.7 s mask budget can stop the trial. Stop after any unconfirmed native output and inspect it before starting another trial. Never force-close a modified presentation.

### Checked drafts with active native saving

On the checked recovery command add `--commitDraft` for the active-save arm. Rebuild the macOS helper with `bash scripts/build-media.sh` first. Use a fresh isolated directory per trial.

```sh
node scripts/smoke-pixels.cjs --task reconcile --group B+ --auditDisk \
  --boundWrite --checkDraft --commitDraft --recover \
  --materials "$lab/input.json" --wav "$lab/order.wav" --out "$lab/active"
python3 scripts/score-pixels.py "$lab/active"
```

The host may save the single granted, initially empty TextEdit document after a checked write. This is an execution policy inside the same Pi action. The model does not select a file or send a save shortcut. The native helper validates the app, foreground, PID, window, local document, current text and user inactivity. It invokes the app's unmodified Save menu command, then checks file contents and editor identity again. Equal disk bytes skip the command. A nonempty conflicting file prevents the command. Do not retry a save with unknown outcome. The independent scorer requires a matching disk digest before the tool receipt, exact disk bytes at the judge and before cleanup, and an exact file afterward for active-save credit.

A correction needs a fresh formal call and a matching receipt. Stage Manager can remove an inactive Safari window from the on-screen list. The task-local helper can recheck its content in the background only against the exact AX window it saw in the foreground, with the original URL, process and window number. No input receives that exception. In the commit arm, a recognized multiline format violation asks for a new single-line proposal before any edit. The comparison retains the raw current view to distinguish the two amount columns.

For a consumed comparison in this arm the six-unit replay floor remains. The controller gives recent speech a shorter grace interval and reserves four media units after message completion within the bounded timeout. A new call retires the early timer. This is still a recorded-input benchmark. A microphone must never feed a synthetic replay into the user's session.

### Bounded ACK reminder experiment

For a separate recorded treatment use the checked commit flags above with `--ackCue "$lab/ack.wav"` and omit `--recover`. Generate the neutral input in the same lab directory.

```sh
say -v Tingting -r 260 -o "$lab/ack.aiff" '系统提示，请按回执继续操作。'
afconvert -f WAVE -d LEI16@16000 -c 1 "$lab/ack.aiff" "$lab/ack.wav"
```

This is an extra synthetic audio input on the model's PCM channel. It carries no values, user goal, action or new write authority. Count it as assistance whenever even part reaches the channel. It is disabled by default and incompatible with goal replay, microphone input and intervention tracks. Its WAV digest identifies the arm. The one-shot timer starts on the matching consumed comparison (five idle units) or checked mismatch (three units), with brief grace for speech. A fresh call cancels the remainder. The tool still requires unchanged foreground, evidence, editor, draft and a new valid model proposal. Never count the negative controls in the ordinary task denominator.

### Checked formatting and a shorter decision prompt

`--formatRepair` requires `--boundWrite --checkDraft --commitDraft`. This experimental B+ option accepts numeric comma pairs separated by one space, a row break or a literal backslash-n when the spoken delimiter is an ASCII comma. The candidate must pass the existing checks on the observed columns and keys. Only separators may change. The wire proposal remains intact and the scorer reconstructs the exact sequence independently. Track formatted inputs separately from autonomous correction and from first-pass success. If the requested column is ambiguous the independent grader still requires the exact requested column. The flag grants no permission to retry a failed write.

### Cross-application stock allocation and reports

The stock profile uses a file in Finder with four minimum levels and a separate Safari inventory with six rows, including unmatched items and a frozen shortage. It tests a join, exclusion, arithmetic and ordering. All content is synthetic. The three-column inventory cannot use the two-column paired comparison. No transcript, dedicated stock tool or semantic checker is available during the trial.

```sh
say -v Tingting -r 205 -o "$lab/restock.aiff" '打开访达里的文件，查看每个货号的下限，对照浏览器的库存表。只补状态正常并且库存低于下限的货品。缺多少补多少。按货号从小到大，在空白文稿里写一行，每项写货号和补货数量，所有数字之间用英文逗号隔开，不要写别的。'
afconvert -f WAVE -d LEI16@16000 -c 1 "$lab/restock.aiff" "$lab/restock.wav"
node scripts/smoke-pixels.cjs --task restock --group B+ --auditDisk --saveInput --wav "$lab/restock.wav" --out "$lab/stock1"
```

Use `--saveInput` with restock or the two report commands above to persist model-authored text in the newly created fixture after a second exact TextEdit read. This verifies the transfer only. Wrong proposals may persist and fail the objective grader. In report trials the final Pi invocation for Keynote starts a single 20 s local masking budget. Keynote is never added to the desktop video permissions. The native plugin checks the foreground AX document and SCWindow identity for every step, independently reads the inserted page, verifies the export and reopens the saved file. Its AX and SCWindow observations are local metadata. They do not represent visible pixels in the model stream. No other transition receives that budget. Report the number of masked slots separately.

For matched stock trials, `--materials FILE` accepts JSON with only the original synthetic `source` and `ledger` strings. The later B+ profile can align two small, unquoted tables with a common numeric key and different columns. It displays every row, marking missing values with a dash. No calculation, filtering, or selection happens locally. `--saveInput --formatRepair` additionally permits joining numeric pairs into a single line when local speech recognition detects an explicit ASCII-comma request. No transcript is sent. Check the `scoped.aligned` and `scoped.format` events separately. An echoed value may be wrong even if the requested formatting is exact.

### Report timing and target checks

For the active-save profiles pass `--saveInput` to both report commands. Use a fresh output directory each time. Score the directories with `scripts/score-pixels.py`. A correct draft does not establish report success. The two optional metrics `speech_to_reopen_ms` and `revision_to_reopen_ms` end at the verified native reopen and close event. They are populated only for independently verified files. They start at the last sample of the initial recording and of the intervention respectively. Neither includes playing the instructions over speakers.

A local guard regression can be checked without writing a page. Use two disposable, saved Keynote documents with the same size and a two-point horizontal offset. Focus the intended document and run the following command with its absolute path.

```sh
.build/SurfaceRTC "$file" keynote --inspect
```

Require a single matching window ID. Repeat with the unfocused path and require rejection. If both windows have **identical** geometry, neither can be safely distinguished by bounds and inspection must fail. Inspection rechecks the focused AX file and exact frame against SCWindow and WindowServer. Keep the original pixel-capture guard in force. Never fall back to a nearest window or touch an unrelated document to resolve a tie.
