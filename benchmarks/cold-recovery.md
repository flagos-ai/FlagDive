# When should an actor start over?

The screenshot operator can close a stalled session once and ask the same
MiniCPM-o 5.5 actor for a fresh proposal. This option is experimental.
It does not replay an action, infer a missing argument or read the judge.

## Decision boundary

Set `FD_OSWORLD_FOLLOWUP=cold` with the bound policy and live view checks.
The default remains off. Value `1` keeps the older same-session opportunity.
The selected value is part of the actor fingerprint and the batch plan.
Do not change profiles within an existing run.

1. The ordinary decision budget ends without a step. At least one primary
   proposal received a recoverable pointer, locator or key refusal. Silence
   alone, a submitted step (including WAIT), a field review, an operator
   veto or an ambiguous write cannot request a new context.
2. Check the current screenshot, seal the old input stream and drain the
   old receipts. Do not admit anything the model proposes during the drain.
   An unapplied receipt, a failed close, a different owner or cancellation
   ends the attempt.
3. Open the same actor with its original request and tool grant. A fixed
   note records that no input was sent and gives the refusal category.
   No operands, coordinates, prior key values or expected state carry over.
   Compare the live view again before asking for a proposal.
4. The new proposal uses the existing Pi dispatcher, guards and focus
   policy. Verify the live screen and cancellation before committing input. The
   ordinary field check can withhold typing and require a new proposal.
   No extra desktop step or additional eight-read budget is allocated.

The operator can explicitly report that an input was never sent. This
becomes a negative receipt and a local stop. If submission throws, the
result is unknown. Neither case is permission to retry a write.

## Static refusal and waiting controls

[24 independent sessions](cold-requests.csv) at `ec8ed2a` use the same
[Ubuntu desktop and 12 requests](slot-probe.md#cold-start-proposals-on-a-clean-desktop)
as the earlier cold-start controls. Each pair uses one raw request. The
controller runs the regular Pi checks. Its only possible response to a
dispatch is a negative dry-run result. There is no input device, live
view or file judge. An unchanged JPEG cannot test a real lease.

All four passive requests in each arm produced zero calls. Of the eight
action requests per arm, six produced a convertible non-wait input in
base and five in cold. One in each arm reached WAIT. All 26 receipts per
arm were applied. No attempt reached the restart boundary. The differing
proposals therefore provide no evidence for or against a restart.

Run in CSV order with the clean JPEG and idle, private endpoint below.

```sh
node tests/restart-probe.cjs "$IMAGE" "$REQUEST" "$MODE"
```

## Isolated cross-application comparison

The independent fixture opens real Chromium and Mousepad on a fresh
1920×1080 Linux desktop. The request in Chinese asks the actor to transfer
a named city's reference number from a shuffled table into the empty
document and save it. Both the task and table are synthetic. Every pair
uses a new seed. We vary the window placement and the target row. The
controller receives the seed to initialize the operator, but passes only
the original request, screenshots and receipts to the actor.

The Mac controller used macOS 27.0 on Apple silicon with Node 22.23.1.
The Debian 13 x86-64 guest used Xvfb, xfwm4, Chromium 156 and Mousepad.
The patched LAN service received one 1920×1080 JPEG per silent 1,000 ms
model unit, four slices. Pi was the only tool runtime. No additional
decision model, GUI-Owl, AX, OCR, DOM, clipboard transfer, microphone
or external verification hints. This is separate from live 10 Hz voice
and from the official OSWorld and Arena scores.

Each comparison has 20 paired requests. The order alternates between
base and cold. Each arm uses one attempt per seed and up to eight posts
including waits and terminal actions. The second comparison repeats the
same materials. Do not pool the two comparisons as independent samples.

- Broad (`0e15913`) exposes the normal grouped screenshot vocabulary.
  The X11 operator can still veto input it cannot post.
- Seat (`f052181`) describes the actual input grant to the actor. It
  uses a single click tool instead of a grouped pointer, excludes unavailable
  actions and validates the editor key and text subset locally. It can
  return an explicit refusal to the actor before sending input. This
  changes several factors together. The scope comparison is sequential.

Both operators restrict input to the isolated windows. The writable
window alone accepts text and editing shortcuts. The agent must choose
each application, location, text and save action. The judge revokes the
grant before reading the file. Success requires the exact five-digit code,
with at most one trailing newline. A click, successful receipt, visual
change or DONE is insufficient. No file is repaired by the controller.

Timing starts before the actor connects, after initial window setup.
First input is measured at submission of the first accepted non-wait,
non-terminal action. First change is measured on receipt of a different
JPEG after an input. Session duration includes the receipt drain and
excludes final judging. An absent input has no latency value. All times
are milliseconds. P50 is the median and P95 is nearest rank.
