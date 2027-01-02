# Repeated completion proposals

Inspect an archived Realtime trace locally, with one complete session per
file. The summary omits IDs, arguments, pixels and text. The auditor
uses the client ledger only. It never opens a transport or dispatches a tool.

```sh
node benchmarks/finish-audit.cjs < /path/to/events.jsonl
```

Each closed decoder unit with a parsed `finish` falls into one category.
`single` means one proposal, `mixed` includes other or malformed proposals,
and `repeated` means two or more finishes alone. Empty units break a streak.
`finish` and `repeatedCalls` count calls. The unfinished counters keep the
tail outside those totals. `possible` assumes current images and explicit
receipts. It is an upper bound before applying the per-session budget.
`hints` counts client hint decisions. Only the recorded tool results and
applied receipts can establish delivery. None establishes task success.

## Observed before the change

| Frozen cohort | Sessions | Units | Finish calls | Single units | Mixed units | Repeated units | Repeated calls | Longest streak | Possible |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| uniform-01 | 13 | 1410 | 12 | 3 | 4 | 1 | 4 | 1 | 1 |
| uniform-02 | 13 | 1576 | 42 | 1 | 41 | 0 | 0 | 0 | 0 |
| uniform-03 | 13 | 1631 | 29 | 6 | 19 | 0 | 0 | 0 | 0 |
| uniform-04b | 13 | 1635 | 139 | 6 | 133 | 0 | 0 | 0 | 0 |
| uniform-05, C2 only | 1 | 416 | 1472 | 1 | 2 | 327 | 1467 | 97 | 323 |

The last row is a failure investigation on the frozen `019b894` run.
All 1,472 parsed finishes had empty arguments. Four of the 327 repeated
units started with outstanding receipts. The raw trace cannot establish
visibility at every proposal. The concentration in one session makes it
unsuitable for estimating a general failure rate or a treatment effect.

## Runtime behavior

Every conflicting call still gets a negative result. Once per session
with negotiated receipts and text support, the first eligible unit adds
`review: recheck_goal_one_call_only` to the first claim's existing rejection.
Eligibility requires current observations at each proposal, an empty
argument object on every finish, no other proposals, no pending receipt
at the first claim and no intervening cancellation or media invalidation.
It never grants completion, chooses an action, creates a new turn, or
replays an input. Validate recovery, incorrect completion and timing on
fresh sessions separately.
