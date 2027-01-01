# Inspecting the active field before typing

[Per-run counters](focus-trials.csv) · [Operator protocol](verified.md) ·
[Goal 1](README.md)

These are successive development attempts on two OSWorld assignments.
They do not form a single fixed-policy evaluation. All use the same pinned
Ubuntu guest, 2 GB RAM, 1920 × 1080 screenshots and up to four image slices.
MiniCPM-o 5.5 on the patched service is the only model. Pi is the only action
dispatcher. No task-specific app plugin, accessibility tree, OCR, external
grounder, script execution by the actor or additional decision model. There is
no live audio or 10 Hz stream here. Every attempt starts from a fresh guest.
The 60 s post-reset and 20 s pre-evaluation waits apply starting at 751608f.

## Editor

The five editor runs use the original assignment
`vs_code/57242fad-77ca-454f-b71b-f187181a9f23`. A new document, successful
text entry and even the actor's DONE are insufficient for strict success.

- code-03, slots. The editor was now visible at step zero. The first click
  still activated mail. All four receipts arrived before the three consecutive
  empty units that ended this attempt. Three guest steps, timeout.
- code-04, focus. A keyboard shortcut created one empty editor. The actor
  typed a file location into the document body and timed out after three steps.
  A read-only observer got 46 negative file responses.
- code-05, bound. A field mismatch prevented a write. The actor opened the
  save dialog but entered only a basename while the home directory was
  selected. It also opened two redundant tabs. Three field checks across
  four task contexts, median handoff 1,973 ms. The actor alternated waiting
  and saving, with 13 save shortcuts. Official reward 0 at 30 steps. 135
  negative file responses, ten unavailable reads during startup.
- code-06, bound with shortcut history. A repeated shortcut was refused
  after review. The actor created one tab and entered the correct absolute path
  in a real dialog. The file did not appear. The last observation still
  showed an untitled document, followed by DONE. Reward 0 in 28 steps.
  Ten reviews across eleven task contexts (median handoff 1,898 ms) had
  a next-post P95 of 4,133 ms. Two of those images were byte-identical
  to an earlier reviewed image. 144 negative file responses and seven
  unavailable reads during startup. Five save and five save-as shortcuts
  still occurred. The shortcut guard never fired on this trajectory.
- code-07, bound with pending file-field feedback. A repeated shortcut and a
  conflicting text destination were refused. The actor requested Save. After
  the typing receipt, the controller reported that the dialog might still be
  open. The actor saw the path, chose Enter, saw the named file in the editor
  and requested DONE after one empty unit. There was one pending notification
  and no automatic keypress. All 13 tool receipts were applied across three
  actor contexts. Two independent field checks took 2,040 and 2,176 ms.
  The first post took 913 ms from the initial observation. DONE came at
  21.126 s on that clock, including the step pauses. The final receipt was
  applied 314 ms after the tool result, EOS followed 68 ms later and the
  context closed with zero unconfirmed calls and zero audio packets. The
  unmodified evaluator returned 1 at five steps. Separately, 17 consecutive
  file reads returned an empty file, appropriate for this creation task,
  following 56 negative reads and nine unavailable reads during startup.

The editor evaluator reported that a pipe argument was treated as a file
operand in the listing command in all three evaluated editor attempts. The listing
showed an empty desktop for code-05 and code-06 and the requested filename for
code-07. We kept the original judge and recorded read-only
file checks separately. Counts above are repeated observations within a
single trial. Neither the judge nor this observer
sends events to the actor.

## Unfamiliar editor

We also ran `gimp/7767eef2-56a3-4cea-8c9f-48c070c7d65b`, a desktop preference
change, without giving the actor any app-specific command, shortcut or menu
choice. The same frozen assignment was reset each time.

- gimp-01 posted the same menu shortcut 28 times. The actor saw multiple
  identical frames without changing strategy. Reward 0. Offline replay of
  ineffective combinations flagged this sequence before post index 5 and
  the code-05 sequence before index 15. Neither replay is an action trial.
- gimp-02 timed out after three steps. The controller rejected a pointer
  proposal at schema validation, then rejected three key proposals. The
  original logs do not contain the rejected arguments. Two of five later
  read-only reproductions with the same frames and recorded receipts matched
  the full tool-name sequence, proposing a point without a mouse operation
  and the modifier Ctrl on its own three times. The other three diverged
  early. These reproductions suggest a failure mode. The original arguments remain unknown.
- gimp-03 included separate refusal reasons for incomplete pointer requests,
  bare modifiers and unsupported keys. Four unsupported key requests were
  refused. Three were followed by a single key and one by WAIT on the
  same observation. All 97 tool receipts were applied. Reward 0 at 30 steps.
  The model opened unrelated dialogs and did not visibly switch the theme.
  The earlier modifier-only sequence did not recur exactly. Neither
  continued activity nor different tool selection proves improved accuracy.

## Interpretation

Both evaluated GIMP attempts failed to produce the requested preference
file. All eight runs emitted zero audio packets, including the timeouts.
The screenshot profile supplies silence, so this cannot establish spoken
response behavior under full duplex. An applied receipt proves neither
useful progress nor correct completion.

The serial field checks can prevent a misplaced write at the cost of a
new context and extra latency. One successful editor attempt does not
isolate the effect of the feedback or demonstrate reliability. Next, test
whether the actor recognizes the active application, the requested target
and prior state changes before retrying on unseen layouts. Keep #6 in
validation. These two development cases cannot substitute for the frozen
50-task pilot or a full OSWorld-Verified result.
