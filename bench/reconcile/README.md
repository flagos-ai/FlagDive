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
