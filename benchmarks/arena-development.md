# Development diagnostics excluded from the leaderboard

[Run counters](arena-development.csv) · [Evaluation integrity](README.md#generalization-and-evaluation-integrity)

These are isolated experiments on two known environments with the patched
MiniCPM-o 5.5, Pi, and optional GUI-Owl 4B used only for click coordinates.
No other decision model participated. The actor received the official
English user request and streamed browser sound and pixels at 10 slots/s,
1,000 ms per model unit. No human microphone. Each experiment retained
its own failures. **All rows are excluded from the aggregate.**

| Attempt | Detailed report | What the log established |
| --- | --- | --- |
| b1-15 | 0 | The first click opened the task. All 15 choices timed out. |
| b1-16 | 0 | Six wrong choices, then nine timeouts. The model posted 96 pointer moves. It requested finish early. |
| a1-01 | Missing | Operator stopped after 90.4 s. The actor chose the correct initial button. An unrelated animation invalidated its click. The browser stayed in the lobby. |
| a1-02 | 144 | The same target survived a local pixel check. Two correct choices out of ten. The browser recorded 107 key events within rounds, only 10 during the pick phase. The runner posted 109 key presses overall. The many early inputs preclude a claim of successful tracking. |
| b1-17 | 0 | Three wrong choices, twelve timeouts. The model ended after 46 media units. Of 162 tool proposals, 151 requested passive observation. |

The grounded and bounded variants selected available tools using words in
the user request. That couples execution to wording and makes transfer
uncertain. The queued series was stopped after b1-17. Only the browser
clock continued while that result settled. The complete ledger is retained
to illustrate both false starts and premature completion. No result is
transferred to the new run.

## New protocol

Starting at 1af243d, the actor uses one fixed live computer plugin within
each capability track. There is no lexical control selector or synthetic
observation tool. The runner registers the tools before the host sends the
prompt. The service profile and actor hash must match across all 13 tasks.
A separate OSWorld change replaced the file-only hint with identical
post-input review across all field types.

Offline configuration tests covered all 13 official briefs plus four
unrelated user instructions across both localization settings and both
service profiles. Within each group the session configuration was identical
after extracting the unchanged user text from the standard service's
transport. These 68 checks verify configuration only. Transfer still
requires execution on previously unused tasks. A1 and B1 were used for
development. Keep those results visible alongside all other environments
and identify their prior exposure.

## Local audit

Run `python3 benchmarks/arena_trace.py --run LABEL COMMIT DIRECTORY` for
each completed trial, repeating the option to retain the full chronology.
No screenshots, model arguments, user text or host paths are exported.
The revision argument is an operator label. Check it against the frozen
checkout and compare the recorded actor and tool hashes separately.

- A blank score indicates no detailed export. Zero is a scored failure.
- Sent, received frame events, accepted image slots and held slots are
  separate counters. Age is measured from local capture receipt to slot
  telemetry. P50 uses the median, P95 uses nearest rank. Gap events may
  overlap within one suspension. A recovery count refers to resumptions.
- Posted counts require a matching browser acknowledgment. Applied counts
  include consumed refusals. The post-cutoff column counts requests
  dispatched after a local seal. Neither can certify the task outcome.
- The actor clock includes startup through model close. The total clock
  includes waiting for an official export after actor input has ended.
  Media drain alone cannot certify continued engagement or eligibility.
