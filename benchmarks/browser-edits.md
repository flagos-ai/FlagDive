# Keyboard input on a disposable Linux field

This diagnostic separates three events in #6. Was the proposed chord
executable? Did the actor propose another action in the same unit?
Was the requested state still present when the actor stopped?

## Method

MiniCPM-o 5.5 on the patched LAN service was the only decision model.
The controller ran on Apple silicon with macOS 27.0 and Node 22.23.1.
The operator ran Playwright 1.61.0 and Chromium 156.0.8078.159 on a
Debian 13 x86-64 guest. Each attempt used a new browser, sandboxed and
offline, with a focused HTML textarea. The initial note contained two
random eight-digit hexadecimal strings. The host staged real browser edit
history before starting the actor. There was no personal desktop or profile.

The actor received the request once as text, one 1920×1080 JPEG per
silent 1,000 ms model unit (four slices), and ordinary tool receipts.
It had up to six posts including waits and terminal actions. Pi checked
each action. No AX, DOM, clipboard content, judge output, GUI-Owl or
additional planner was supplied to the model. These are screenshot
diagnostics, separate from OSWorld, Skydive-Arena and live 10 Hz speech.

Each comparison used 20 fresh notes with five examples of each request,
two first attempts per note in alternating order across blocks and equal
initial JPEG hashes within each pair. There were no retries. A fresh actor
session ran in an idle model slot during VM resets. The two comparisons
used disjoint notes. Do not pool their controls. These are small samples
from one field layout and four instructions.

The judge ran after actor shutdown. Undo and redo require exact earlier
and restored text, respectively. Select requires the entire range and
unchanged text. Clear requires an empty value. Selection measures the
stored range, without requiring the field still have focus. Ever matched
includes input and selection-change events as well as the final read.
A correct state can outlive a stall. DONE alone never scores a success.
Timing runs from before the first screenshot to first proposed input
sent to the browser, or to actor shutdown including receipt drain. It
excludes browser setup and final judging. P50 is the median and P95 uses
nearest rank. Timing is in milliseconds.

## Key declaration

[All 40 attempts](browser-edits.csv) at `3bea15e`. The `keys` arm expanded
only the key argument description to explain syntax and permission limits.
The executable chord set and the default tool description stayed fixed.

| Arm | Final | Ever | Undo / redo / select / clear (each /5) | Correct / wrong DONE | Posted keys | First input P50 / P95 | Session P50 / P95 |
| --- | ---: | ---: | --- | --- | ---: | ---: | ---: |
| Base | 13/20 | 13/20 | 5 / 1 / 5 / 2 | 3 / 3 | 33 | 1014 / 1202 | 2711.5 / 4749 |
| Keys | 11/20 | 13/20 | 5 / 2 / 3 / 1 | 4 / 4 | 34 | 963.5 / 1167 | 2885.5 / 3818 |

Nine notes succeeded in both arms, four only in base, two only with
the description and five in neither. Two selections reached the correct
state and lost it in the keys arm. All 79 observed key proposals had
executable syntax. All 90 and 88 receipts were applied, including
refusals. Eleven units across both arms began with two key proposals.
The log never stores the proposed key values, so we cannot infer what
a rejected key would have done. Keep the original description.

## Two proposals in one unit

The `burst` experiment uses the base vocabulary. It is available only
to the disposable browser test. The actor must explicitly propose two
distinct calls in one unit. The controller can retain at most one extra
field-local editing or navigation key. It cannot add a key, choose the
action order from the request, or reuse an old proposal after a refusal.
The two actions remain serial and each consumes one post.

The first action must change pixels and move the selection without an
edit. The operator can veto the second input. It checks the same focused,
editable field, selection, edit generation and a 500 ms deadline. The
controller also compares a fresh JPEG and rechecks cancellation and
the dispatch deadline. Typing, clipboard, focus traversal, global
shortcuts and other actions cannot be retained. This operator has
privileged access to its own field for vetoes. This is insufficient for
arbitrary desktops and is disabled in both the live and scored runners.

[All 40 attempts](browser-edit-burst.csv) at `8fdc8f3`. The only arm
difference was the guarded continuation, with no additional prompt.

| Arm | Final | Ever | Undo / redo / select / clear (each /5) | Correct / wrong DONE | Posted keys | First input P50 / P95 | Session P50 / P95 |
| --- | ---: | ---: | --- | --- | ---: | ---: | ---: |
| Base | 11/20 | 11/20 | 5 / 0 / 5 / 1 | 2 / 2 | 29 | 943 / 1086 | 2549.5 / 3744 |
| Burst | 13/20 | 13/20 | 5 / 0 / 5 / 3 | 2 / 1 | 30 | 951 / 1198 | 2449 / 3090 |

Ten notes succeeded in both arms, six in neither. All discordant pairs
were clear requests. On pairs 3, 7 and 11 only burst succeeded. These
were the only episodes with two posts from the same unit. Two of the
three ended without DONE. The remaining two same-unit key pairs in
burst (15 and 19) triggered a view-check veto after the first input.
Pair 19 succeeded only in base. Both vetoes returned `scene_changed`,
which at the frozen revision could mean a different JPEG or a lost
field lease, including expiry. The later diagnostic separates causes for
future runs. We cannot recover these two causes from the saved traces.

All 79 and 67 responses were applied respectively, including refusals.
Neither arm solved any redo request. The difference of two successes on
this narrow fixture and the slightly slower median first input do not
justify enabling a second action on arbitrary desktops. In particular,
this test does not demonstrate reliable task completion after a veto.

## Reproduce

Use an isolated, non-root Linux operator with Chromium sandboxing and
a local Playwright installation. Provide an executable `FD_EDIT_HOST`
that launches this command there with stdin and stdout connected and
no banner. Keep the timeout and use a fresh browser for each row.

```sh
exec timeout 45 node /checkout/tests/browser-edits.cjs --host /absolute/path/to/playwright
```

On the controller install with `npm ci --ignore-scripts` and reserve an
idle, private loopback forward on port 51284 to the patched realtime
service. Run one ledger row at a time in the recorded order.

```sh
export FD_EDIT_HOST=/absolute/path/to/operator-launcher
node tests/browser-edits.cjs "$SEED" "$TASK" "$MODE"
```

Choose the seed, task and mode columns from the corresponding CSV.
The initial hash covers the base64 JPEG string and the final hash covers
UTF-8 text. The batches field separates model units with a pipe and uses
a dash for no calls. Post indices start at zero and refer to those units.
The final receipt drain may include retired calls outside the batches
and applied counts. It cannot send new input. The limit refusal column
counts extra actions, the refused column counts dispatch refusals and
unposted finishes are counted separately from both. Elapsed time and
generations may vary. Run `npm test` without a
model to check the published ledgers, including exact hashes of expected
text, paired starting images and the relationship between units and posts.
