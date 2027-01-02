# FlagDive Goal 1

[Phase 1 evaluation](https://github.com/flagos-ai/FlagDive/issues/17) follows
[MiniSkydive §4](https://arxiv.org/html/2612.35593v1).
MiniCPM-o 5.5 is the only decision model. Pi runs the tools. Keep solo, GUI-Owl
4B coordinate assistance and native AX in separate cohorts. AX, DOM, OCR,
private game state, judge feedback and scripted actions are excluded from the
black-box tracks. Keep patched and standard services separate. Record negotiated
features, tool permissions, model revision, client commit and hardware per run.
Do not select the best of multiple attempts. Report failures and interrupted runs.

Compare the [speech and tool-slot probes](slot-probe.md), the
[offline browser click recovery experiment](repoint.md),
[live desktop diagnostics](verified.md) and [Arena runs](arena-run.md).
The speech probes have no executor.

The [live receipt audit](receipt-order.md) follows a tool proposal through
result submission and server acknowledgment. It includes both rejected
feedback variants and separate repeated trials with the retained change.

## Frozen inputs

Use clean upstream checkouts. The optional browser dependency belongs in a
separate environment. Keep working data under the ignored experiments directory.
From the FlagDive root run

```sh
out=experiments/runs/goal1
mkdir -p "$out"
git clone https://github.com/MiG-NJU/MiniSkydive "$out/MiniSkydive"
git -C "$out/MiniSkydive" checkout 55382bfa4b0734debf00c2dde039a44ac342f878
git clone https://github.com/xlang-ai/OSWorld "$out/OSWorld"
git -C "$out/OSWorld" checkout d8fa07996d58e6d0b88932502716d91b6feb3f6a
python3 -m venv "$out/pw"
"$out/pw/bin/python" -m pip install playwright==1.61.0
"$out/pw/bin/python" -m playwright install chromium
"$out/pw/bin/python" benchmarks/arena.py --preflight "$out/MiniSkydive"
python3 benchmarks/osworld.py "$out/OSWorld" > "$out/pilot.json"
cmp benchmarks/pilot50.json "$out/pilot.json"
python3 benchmarks/osworld.py "$out/OSWorld" --full > "$out/all.json"
```

### Skydive-Arena

[Upstream interface](https://github.com/MiG-NJU/MiniSkydive/tree/55382bfa4b0734debf00c2dde039a44ac342f878/skydive-arena).
See the [live browser runner](arena-run.md) for separate, isolated trials.
Preflight opens fresh offline English agent lobbies at 1280×800 and prints the
hashes of the supplied prompts. Start is an **agent** action. No preflight or
upstream navigation check earns points. Use the default editions, continuous
ladder and official seeds of this commit. Confirm equivalence with the authors'
configuration before claiming a head-to-head win.

The actor receives only the official prompt, screen pixels and game audio.
The world clock keeps running. After the actor stops, the operator saves the
detailed log, separate from model input. Each entry JSON has task (A1 through
E4), report (unmodified detailed export), and config (revision, lang en,
viewport [1280,800], model MiniCPM-o-5_5, input screen+audio, actions
mouse+keyboard, track solo or owl4b, service upstream or patched, plus shared
run metadata). Run `python3 benchmarks/arena.py --score entries/*.json` on
one cohort. A1 sums ten weighted rounds. The other twelve use the upstream
rounded average over five levels. Overall is the unweighted mean across
thirteen tasks. Audio-visual is the mean of B1–B3. The checker verifies
structure and arithmetic. Inspect capture continuity and provenance separately.
A missing or invalid export leaves the cohort incomplete.

### OSWorld-Verified

Use the pinned
[360-task manifest](https://github.com/xlang-ai/OSWorld/blob/d8fa07996d58e6d0b88932502716d91b6feb3f6a/evaluation_examples/README.md)
as the declared cohort. The correspondence to the paper's individual task IDs
is unconfirmed. The 50-task pilot uses proportional largest-remainder allocation,
alphabetical ties and ascending SHA-256 of FlagDive/goal1/pilot-v1/domain/id.
The full 360 runs are independent of the pilot. Use Ubuntu 1920×1080, screenshot
observations, keyboard and mouse, 30 steps, fresh isolated state per case.
Use upstream reset, step and evaluate. Keep setup and judge data outside the
actor. Skip unsafe or unauthorized actions, record the block and retain the
denominator. No personal accounts or shared desktop.

See the [isolated screenshot runner](verified.md) and
[first frozen pilot](verified.md#first-frozen-pilot). That pilot had 0/50
strict passes, including 35 local timeouts. A separate [paired pilot](verified.md#paired-pilot-results)
scored 0/50 solo and 1/50 with coordinate assistance. Only 11 assignments
per arm reached evaluation. The full cohort remains unscored.
For each cohort use `python3 benchmarks/osworld.py "$out/OSWorld" --score trials.jsonl`
(add `--full` for 360). Each line has domain, id, steps, status and reward.
Use evaluated for official rewards and zero for error, timeout or blocked.
Strict success requires reward exactly 1. Report mean reward separately.
Unevaluated assignments preclude a fully evaluated claim.

## Acceptance evidence still required

| Metric | Required | Stretch |
| --- | ---: | ---: |
| Arena overall / audio-visual | >453 / >400 | >650 / >650 |
| Verified strict success | ≥47.2% | ≥55% |
| Everyday first pass / cross-app / two revisions and resume | ≥90% / ≥85% / ≥85% | ≥95% each |
| End of speech to first effective action P50 | <1.5 s | <800 ms |
| Revision completed / work resumed P50 | <2 s / <3 s | <1 s / <1.5 s |
| Local interruption | <50 ms | <30 ms |
| Stale writes after cancellation | 0 | 0 |
| Continuous stable operation | ≥30 min | ≥2 h |

Run at least 20 independent trials per in-house category. Publish denominators,
first-pass and recovered outcomes, P50/P95 and known regressions. Live human
duplex, user takeover, offline private deployment and service compatibility
need separate checks. A playback or a local diagnostic cannot satisfy them.

## Generalization and evaluation integrity

Train and improve for use across applications. Never implement a rule whose
purpose is to raise a benchmark score. This applies to prompts, routing,
permissions, sampling, retries, target selection, timing and verification.

- Register controls before receiving user text. The fixed actor can use
  the user's words, pixels, sound and receipts. The controller must never
  parse a brief, fixture, seed, task ID, app label or evaluator state to
  choose an input, alter tools, add hints or supply an answer.
- Keep environment setup, transport, safety boundaries, action translation
  and scoring separate from model decisions. Host-only terminal detection
  can revoke input and collect a result. No score or condition for success
  returns to the actor. Never drive an action from judge state.
- Freeze the source, tool and service profile before a cohort. Record
  first attempts, unsuccessful runs, retirements and operator interventions.
  Exclude prompt-dependent historic controls and special-purpose demos.
  A changed profile starts a new cohort. Do not pool versions or pick retries.
- Demonstrate a general mechanism with unrelated instructions or applications.
  Use held-out tasks for claims. A higher score on known prompts alone does
  not establish generalization. Report capability restrictions and regressions.

## Prior exposure

The [exposure record](exposure.json) lists tasks exercised during development
before the uniform-policy run. It is read only by the post-run reporter.
All 13 Arena lobbies were opened to check setup and prompt transport. Two
environments had prior live attempts and eleven had no recorded prior live
run. The frozen OSWorld pilot has three assignments with previous attempts
and 47 without. These labels describe our execution history. They do not
prove absence of training exposure or a blind test.

After collecting the complete cohort, run

```sh
python3 benchmarks/transfer.py arena entries/*.json
python3 benchmarks/transfer.py osworld pilot-outcomes.jsonl
```

The official values and denominators remain intact. The additional means
are points per Arena task and strict successes per assigned OSWorld task
in each group. Blocked tasks count toward the pilot denominator. Missing
rows or mixed profiles prevent reporting. Use the pilot exposure file only
for this first fixed run. When transferring to new software, reserve a fresh
set before changing the policy. The 360-task evaluation will need a separate
exposure record that includes the pilot itself.

The current pilot preflight verified all 611 tracked upstream files in the
operator subset against the pinned checkout, the 50 selected IDs, and the
presence of 67 cached setup downloads for tasks without a declared proxy or
fixed IP requirement. Three browser cases declare additional connectivity.
Cache presence does not establish that an assignment is runnable, authorized
or solved.
