# Advisory planner diagnostic

This optional diagnostic runs live MiniCPM-o 5.5 with synthetic Mandarin audio, a matching transcript, 1000 ms units, and a neutral 10 Hz video track. It measures whether the agent can reconcile two data sources after a stall. It provides no measure of pixel grounding, native accessibility reliability, microphone quality or file persistence.

Five held-out pairs each contain two differently ordered sets of five rows with one to three differences. Each trial uses three new offline Chromium tabs. A local test adapter projects them into structured observations, tracks a logical foreground and fills the editable text area. The fixture supplies the initial tab and observations. MiniCPM-o supplies all subsequent tool requests and the output string. No reference answer, expected count, task-specific operation, or success label is sent to any model. The judge computes the expected text after the run. This is separate from OSWorld, Arena and the native Mac tasks.

## Reproduce

Build the Mac RTC helper, set up the [gateway](../../docs/setup.md) and install the project dependencies. The test-only dependency is Playwright Core 1.61.1 with Chromium. Install it outside the project. The normal runtime has no browser dependency. Prepare a fresh directory and use an authorized isolated machine.

```sh
umask 077
lab=$(mktemp -d)
npm install --prefix "$lab" playwright-core@1.61.1
"$lab/node_modules/.bin/playwright-core" install chromium
export NODE_PATH="$lab/node_modules"
say -v Tingting -o "$lab/brief.aiff" "$(cat bench/plan-review/brief.txt)"
afconvert -f WAVE -d LEI16@16000 -c 1 "$lab/brief.aiff" "$lab/brief.wav"
```

The original WAV was 12.62525 seconds, 16 kHz mono PCM16. Its SHA-256 was `31619f3def27aa72b8b076497e8695a098194cb8970aab5ed99db55410c88503`. Voice versions can vary. Use the same WAV throughout a comparison.

Only run the following after approving both [potentially hosted planners](../../docs/computer.md#optional-planning-experiment), the verbatim synthetic brief, categorical action metadata, target aliases and any associated fees. Set `FLAGDIVE_PLANNER_ORIGIN` and `FLAGDIVE_PLANNER_KEY` in the launcher. The diagnostic does not need user documents or a microphone. Keep the private event logs local.

```sh
node bench/plan-review/paired.cjs "$lab/run" "$lab/brief.wav" --allow-both-planners
python3 bench/plan-review/score.py "$lab/run" >"$lab/trials.csv"
```

### Separate enhanced transport

The optional `--action-only` switch selects the enhanced service and requests action-only sampling and explicit ordered acknowledgments. It changes the backend and control instructions as well as speech generation. Missing capabilities stop the run. For the single-arm check, `--solo` excludes planner tools and needs no provider configuration.

```sh
node bench/plan-review/paired.cjs "$lab/check" "$lab/brief.wav" --solo --action-only
python3 bench/plan-review/score.py --solo "$lab/check"
node bench/plan-review/paired.cjs "$lab/enhanced" "$lab/brief.wav" --allow-both-planners --action-only
python3 bench/plan-review/score.py "$lab/enhanced"
```

## Reading the results

- Each block rotates the starting condition. The solo control is unchanged. Each planner condition also exposes an optional request tool and can revalidate previously seen read-only material during recovery. The differences cannot be attributed to the planner alone. Each trial permits up to one safe restart with audio replay.
- A request counts even if it times out or gets rejected. A validated plan is data. Submission records a handoff to the MiniCPM-o session, with no guarantee of use. An observation receipt counts as source evidence only when it contains the entire original table, including when returned by a focus action.
- A positive receipt confirms a write. Passing also requires exactly one verified submission, exact independent DOM readback against a separately computed answer, both source receipts before writing and a successful final stream. The first-attempt column excludes all restarts. The stricter fresh-final column requires both receipts during the final attempt. Failures remain in the denominator.
- Times start at the task boundary after Chromium setup. Switch time ends at the first successful focus receipt for a different tab. Write time ends at the first type submission. Episode time includes session setup, speech, any review, replay and final readback, including unsuccessful episodes. Blank values indicate events that did not occur. Counts span both attempts.
- The scorer rejects incomplete matrices. Preserve any such runs as incomplete and report their coverage. Never silently select the best repeat.

## Standard route results

The fixed runtime was `0917072` and the driver was `e27e618`. This was the standard route with the AX-shaped adapter described above. See [all fifteen trials](trials.csv). Cases were separate from the single tuning fixture. Every first attempt stalled. All ten reviews were triggered by lack of progress during recovery. The model never chose the explicit planning tool here.

| Configuration | First | After recovery | Requests | Submitted plans | Median review, all requests | Median episode, all trials |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| MiniCPM-o only | 0/5 | 4/5 | 0 | 0 | — | 74.82 s |
| MiniCPM-o + MiniMax M4 | 0/5 | 0/5 | 5 | 3 | 5.69 s | 71.75 s |
| MiniCPM-o + DeepSeek V4.1 Flash | 0/5 | 2/5 | 5 | 5 | 2.91 s | 69.44 s |

All six passes received both complete tables during the last attempt and made one verified write. None of the nine failures wrote anything. Five failed episodes received both source tables before stalling. M4 requests in cases four and five timed out at 12 seconds. In case one a valid M4 plan reached the second session before an invalid function call ended the stream with one unacknowledged video frame. The other eight failures stopped for lack of progress. Median time among correct episodes was 75.36 s for solo and 73.88 s for DeepSeek. The all-trial times include early failures.

There is no demonstrated gain over solo here. Keep the existing control as default. The planner variants also change the tool list and carry rechecked observations in the recovery prompt. These five pairs do not isolate planner quality. They provide no evidence of on-device weight residency or of improved full-duplex interaction. No planner data from these runs enters the independent SkyCUA evaluation.
