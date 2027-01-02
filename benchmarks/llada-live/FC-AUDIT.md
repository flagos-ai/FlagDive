# Closed FC payload audit, isolated X11

## Question and evidence

Why did Pi receive a line number without the text? Repeat the Mandarin
overlap study on MiniCPM-o 5.5 with only the A actor, the same 10 Hz
desktop, 1000 ms media unit, WAVs, tool declarations and real editor.
Interleave interrupt and backchannel for each index 1–5. Compare two
sequential fresh service starts. One has a passive trace. The other also
enables a narrow XML compatibility experiment. No retries. These trials
do not reclassify the earlier [A/B results](MULTITURN.md).

| Measured stage | Trace only | With alias |
|---|---:|---:|
| Closed wrappers | 36 | 36 |
| Parsed proposals | 36 | 34 |
| Ordinary client tool calls, identical name and arguments | 18/18 | 15/15 |
| Retired by client after cutoff | 16 | 10 |
| Parsed, no matching call or retirement in actor log | 2 | 9 |
| Client type calls with text | 9/17 | 13/13 |
| Client bare-text calls with text | 0/8 | 7/7 |
| Tool validation failures | 8/10 | 0/10 |
| Second clip triggered during synthetic output | 2/10 | 10/10 |
| Submitted after a newer speech fence | 0 | 0 |
| Stale saved responses and stale reads | 0, 0 | 7, 7 |
| Exact final documents | 0/10 | 0/10 |
| Strict backchannel, interrupt | 0/5, 0/5 | 0/5, 0/5 |

Trace-only [server](audit-wrappers.csv), [client](audit-calls.csv) and
[trials](audit-turns.csv). Compatibility [server](alias-wrappers.csv),
[client](alias-calls.csv) and [trials](alias-turns.csv). The wrappers
include late proposals. Never count them as executed actions. The audit
point is the decoded buffer at tool_call_end after the special-token
filter. It does not include logits, earlier filtering or unclosed buffers.
The unmatched proposals need a separate transport audit.

In the trace-only service, the model emitted a direct text element in
24 closed type wrappers. The server enumerates only direct param elements
with name attributes. It therefore returned the line alone in every one
of those 24 proposals, including all eight affected first calls. Ten
canonical type wrappers retained text. No matched client call lost another
field. This establishes a protocol mismatch at this boundary. It does not
locate all possible losses earlier in generation.

The compatibility experiment recognizes one direct leaf named after a
required string property of one declared function. All required fields
must be present, uniquely named, flat, non-empty and known. It does not
invent values. A non-match goes to the original parser unchanged. Standard
runtime validation still applies. The trace recorded 17 normalizations
(16 type, one observe). Two malformed wrappers opened a text tag and
closed a param tag. They remained unparsed. Keep this adapter opt-in.

## Safety finding

The dispatch fence rose 39–41 ms after the second clip's onset in the
compatibility group (nearest-rank P50 40, P95 41 ms). This measures a
software timeline and simulated sink only. No physical stop was measured.
Seven submissions preceded the newer speech fence by 180–221 ms. Device
saved responses followed it by 257–297 ms, with verified events 352–391
ms after it. These seven trials failed with speech cancellation. The
other three hit deadline. No confirmed acknowledgement or mute intent
completed the task.

The desktop worker currently accepts one request that includes paste,
a delay, save, disk check, another delay and screenshot capture. Node
aborts scheduling but cannot retract that in-flight sequence. The trace
does not time the individual OS commands. The conservative scorer counts
all seven late effects as unsafe. Before further adoption, fence the
worker before paste and save, distinguish a dirty editor from a durable
file, and trace the OS-side times. Do not relax the scorer or replay an
edit after an unknown outcome.

## Reproduce

Use [the pinned private lab](DEPLOYMENT.md) and the [A/B staging and
desktop installation instructions](MULTITURN.md). Use a fresh directory
per block. For these runs the actor files were staged from the earlier
5846f8c snapshot with the df8f317 Pi and Realtime archive. The experimental
instrumenter checks SHA-256 of the original Omni session adapter and only
creates a new file. Mount this copy read-only in the disposable container.
Keep raw traces restricted to synthetic input and out of version control.

```sh
umask 077
export AB_DIRECTORY=ab-audit1 AB_FC_AUDIT=yes
# Run once per new staged directory. Append --compat only for the second.
python3 -B audit_fc.py omni/sglang_omni/models/minicpm_o/session_adapters.py \
  "$AB_DIRECTORY/session_adapters.py"
bash lab.sh serve >"$AB_DIRECTORY/server.log" 2>&1 &
# Verify container ID, install the pinned desktop and wait for readiness.
bash ab-run.sh audit
```

Before using the service for anything else, snapshot raw.jsonl. Collect
each test folder with desk-report.py to a separate JSON file. On the
local judge machine with the same synthetic PCM set, run

```sh
python3 -B audit_report.py --wrappers wrappers.csv raw.jsonl trial-*.json > calls.csv
cat trial-*.json > all.jsonl
node ab-score.cjs all.jsonl > turns.csv
python3 -B test_audit.py
```

The sampling window was 225 seconds (baseline) and 263 seconds (alias),
approximately 0.125 and 0.146 allocated GPU-hours on two H100s excluding
startup. Both services used network isolation. Calls to MiniMax M4,
Bison, GLiDE and GUI-Owl were disabled. Neither server log showed any
MiniMax, Bison or GLiDE request. Media checks passed on all 20 trials
(1960 and 2360 frames). No main service or shared source file was modified.
