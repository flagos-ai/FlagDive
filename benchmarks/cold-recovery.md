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

### Results

[Per-attempt ledger](x11-transfer.csv). The base and cold arms use
the same initial JPEG within every pair. The broad and scoped runs
also match pixel for pixel at the start. We retained every attempt.
These are repeated trials of one transfer task family.

| Tools | Session | Any input | Changed JPEG | DONE | Exact file | Applied / calls |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Broad | Base | 2/20 | 2/20 | 0 | 0/20 | 66/66 |
| Broad | Cold | 2/20 | 2/20 | 0 | 0/20 | 66/66 |
| Seat | Base | 20/20 | 3/20 | 14 | 0/20 | 213/213 |
| Seat | Cold | 20/20 | 3/20 | 14 | 0/20 | 215/215 |

| Tools | Session | First input P50 / P95 | First change P50 / P95 | Session P50 / P95 |
| --- | --- | ---: | ---: | ---: |
| Broad | Base | 897 / 908 | 1285 / 1308 | 2066.5 / 8079 |
| Broad | Cold | 891.5 / 931 | 1284 / 1331 | 2074.5 / 8254 |
| Seat | Base | 868 / 1040 | 4982 / 5168 | 3020 / 13432 |
| Seat | Cold | 860 / 1000 | 4969 / 5090 | 2998.5 / 17360 |

In each broad arm the operator vetoed 19 shortcuts and one click. We
cannot infer the particular shortcuts from these records. In the seat
arms, all attempts encountered at least one local grant refusal. The
operator also vetoed one and three shortcuts respectively while a
read-only window was active. Pi delivered negative results as well as
positive ones. The controller can retire unselected calls and read focus
separately. An applied receipt alone cannot establish useful work.

In the seat arms, 32 and 35 clicks and four and two hotkeys were sent.
No typing input reached the editor. All 28 accepted DONEs disagreed with
the file check. Shorter sessions can reflect early failure. No run met the
narrow cold restart condition, so this comparison cannot demonstrate a
benefit from restarting. The default stays off.

### Rechecking completion after a rejected input

A separate diagnostic at `5936c59` reuses the live DecisionGuard. If
the service applied a local grant refusal and no post intervened, the
guard may challenge one finish in the same generation. A fresh decision
requires matching live pixels and remaining budget. The controller never
generates a substitute action. The `withheld` column counts preceding
posts, including zero. A blank means no challenge. Only this cohort
recorded denial categories. The `clipboard` category groups copy, cut and
paste chords. It contains no key values or clipboard contents.

All 20 initial images matched the earlier seat attempts. We applied
203/203 receipts. All 20 attempts proposed a clipboard shortcut, accounting
for all 44 local grant refusals. Three shortcuts also reached a read-only
window and were blocked by the operator. The 32 clicks, three hotkeys and
one wait yielded no typing. Thirteen finishes were withheld, with **zero
subsequent posts in those 13 sessions**. Zero DONEs reached the operator.
Every final file remained empty. A reduced number of accepted false
completions cannot be counted as recovery.

| Review cohort | Count | P50 ms | P95 ms |
| --- | ---: | ---: | ---: |
| First input | 20/20 | 857.5 | 980 |
| First change | 3/20 | 4966 | 5203 |
| Session | 20/20 | 3050.5 | 13085 |

This is a sequential repeat on the same seeds, separate from the cold
comparison. The records do not identify whether a new decision was
available after every challenge. The budget may already have been
exhausted. No production default, grant or scoring condition changed.

## Testing what follows a challenge

The live X11 Omni controller now reports the editor's permitted keys
when a keyboard command fails the local grant check before submission.
This is the same immutable list used to check inputs. The result does
not echo the rejected key, authorize a write, confirm focus or name a
preferred action. Other denials and unknown submission outcomes keep
their original handling.

The follow-up screenshot comparison uses the seat scope with three modes.
These are diagnostics, separate from the 100 attempts above.

| Mode | Feedback on keyboard refusal | Last-slot challenge |
| --- | --- | --- |
| `review` | Status only | Ordinary budget |
| `limits` | Status and editor key grant | Ordinary budget |
| `reserve` | Status and editor key grant | Allow one fresh decision |

The reserve uses the existing one-shot follow-up checks, only if
the challenge consumed the last decision at that step. It cannot replay
a previous proposal. A result that arrives after a proposal, even before
the end of the same media unit, cannot authorize that proposal. Check the
live view again before submission. The post cap and focus checks still apply.
The normal OSWorld profiles and live voice controller do not add a slot.

Each `challenge` record includes the remaining ordinary decisions, whether
the receipt was sent and whether the live screen matched. Until the next
observation, count Pi dispatches, no-candidate markers and refusals.
Separate no remaining budget from a new decision that was idle or refused.
A subsequent post is still subject to the independent file check.

### Paired results

[All 120 assignments in execution order](x11-feedback.csv) ran at
`91e4978` on the isolated Chromium and Mousepad seat. The 20 prior
materials and 20 new materials were interleaved. Each triplet used a
fresh desktop per mode with a rotating order. All 40 triplets matched
on their initial image digest. This was a text request with screenshots
and silent units. Only MiniCPM-o 5.5 made decisions. No locator, AX,
clipboard grant, additional decision model or user intervention.

**Each mode saved the correct file in 0/40 trials.** All 120 files were
empty. All trials submitted input. No typing action posted and no DONE
was accepted. There were 192 clicks, four hotkeys and two waits.
Each mode had 39/40 trials with at least one clipboard shortcut denied.
The remaining triplet ended at a seat veto. A field inspection (67 total)
does not guarantee a subsequent typing proposal.

| Materials | Mode | Calls applied | Clipboard refusals | Withheld finishes | Extra decisions | Subsequent Pi proposals |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Prior | review | 209/209 | 47 | 13 | 0 | 0 |
| Prior | limits | 244/244 | 51 | 14 | 0 | 0 |
| Prior | reserve | 237/237 | 50 | 17 | 17 | 0 |
| New | review | 191/191 | 43 | 12 | 0 | 0 |
| New | limits | 166/166 | 39 | 12 | 0 | 0 |
| New | reserve | 177/177 | 40 | 12 | 12 | 0 |

All 80 challenges occurred on the final ordinary slot. The client returned
the refusal and the live view matched in every case. In 51/80 cases the
budget ended there. In 29/80 the actor received one additional observation.
All 29 returned no candidate to Pi. None produced a second dispatch,
another refusal or a post. An empty candidate slot cannot distinguish
model silence from filtering upstream. We observed no benefit from the
grant list or the extra slot under these conditions. The trial did not
test a wider input grant or a different recovery policy.

| Materials | Mode | First input P50/P95 ms (n=20) | Changed JPEG n | First change P50/P95 ms | Session P50/P95 ms (n=20) |
| --- | --- | ---: | ---: | ---: | ---: |
| Prior | review | 870.5/934 | 3 | 5024/5131 | 3064/17401 |
| Prior | limits | 858.5/964 | 3 | 5037/5117 | 3052/20787 |
| Prior | reserve | 857.5/962 | 3 | 5215/5521 | 3116/19310 |
| New | review | 856.5/957 | 4 | 3282/9735 | 3070.5/17960 |
| New | limits | 861/912 | 3 | 1397/5269 | 3027.5/4943 |
| New | reserve | 865/928 | 4 | 3334/9824 | 3074.5/10946 |

First change includes only trials with a changed observation. Appearance
can change without advancing the task. No successful completion latency
is available. Recreate each row with the seed, city and mode in the table,
using scope `seat`. The offline test in `tests/test_x11.py` regenerates
the expected digits, checks file digests and reconciles each challenge
against the recorded posts and remaining budget.

### Following an unsubmitted typing proposal

The additional `resume` diagnostic uses the same grants and last-slot
policy as `reserve`. An independent focus check still closes the original
connection. On a matching live view, the new connection can receive the
previously proposed field category alongside the ordinary focus estimate.
Only five fixed categories can cross this boundary. The previous text,
pointer, call ID and input authority cannot. A changed view ends the
attempt. The actor must propose a new action and pass the ordinary Pi,
role, freshness, focus and operator checks. The default is unchanged.

The [scoped decision experiment](focus-scope.md) temporarily narrows
the next step after a matching review. It includes foreground evidence
from a post-revocation judge, the negative file results and separate
read-only calibration across screenshot slice counts.

For diagnostic runs with access to the worker, use the
[optional call counters](../deploy/sglang-omni/README.md#optional-offline-call-counters)
to distinguish a pending wrapper from a fully delivered no-action unit.
Keep this observer disabled for normal runs.

## Reproduction

Use a private, disposable Debian account named `fdtrial`, never a shared
desktop. Install Xvfb, xauth, dbus, xfwm4, xdotool, Mousepad, Chromium,
Noto CJK fonts, Python 3 with Xlib and Pillow. Use an isolated network
and no real documents or credentials. The page is a local file. A network
proxy setting does not isolate a VM.

On the operator copy `scripts/x11/{fixture,surface}.py` and
`tests/x11_transfer.py`, retaining their relative paths. Provide an
executable launcher at `FD_TRANSFER_HOST` that runs the following as
the test user, with clean stdin/stdout for the JSON protocol.

```sh
exec env -i PATH=/usr/bin:/bin LANG=C.UTF-8 USER=fdtrial HOME=/home/fdtrial \
  timeout -k 5 60 nice -n 10 xvfb-run -a -s "-screen 0 1920x1080x24 -nolisten tcp" \
  dbus-run-session -- python3 -B tests/x11_transfer.py
```

On the controller use a private, idle loopback forward on port 51284.
Run each row in order, one session at a time. The broad snapshot takes
the first three arguments only. On the current branch supply the scope
explicitly. The final file hash covers the actual bytes and the initial
image hash covers the base64 JPEG.

```sh
npm ci --ignore-scripts
export FD_TRANSFER_HOST=/absolute/path/to/operator-launcher
node tests/x11-transfer.cjs "$SEED" "$CITY" "$MODE" "$SCOPE"
```
