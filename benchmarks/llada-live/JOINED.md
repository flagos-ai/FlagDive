# Live and Agent-Venus on an isolated Linux desktop

C-X is the adapted, joined arm. Use the pinned upstream repositories and
wheels in [DEPLOYMENT.md](DEPLOYMENT.md). The [upstream example](https://github.com/inclusionAI/LLaDA3.0-Live/tree/4b77a081c4961773ef9ccb68ee59fcdae41bf46e/examples/agent_venus)
uses macOS, a different action vocabulary and its own executor. No official
score is inferred from this work.

## Interface and scope

- The upstream Web server and its native Bridge process one real-time
  stream of 400 ms PCM blocks, first available after the corresponding
  samples. The actor supplies only the same local Mandarin recordings as
  the [A-X and B-X study](DESKTOP.md). There is no text fallback.
  Only closed chunk delegations on which Bridge and LiveWire agree enter
  the external agent. The Web preview is kept separate from execution.
  The software sink measures the first PCM packet and reports playout
  using its clock. Audio never reaches a speaker. It is not a verified
  completion statement.
- One H100 runs Live. Two other H100s run the official Agent-Venus-35BA3B
  checkpoint via vLLM. Private offline containers communicate via one
  filesystem socket. No HTTP endpoint is exposed to the host network.
  The voice input and processing loop stays independent of the visual
  responses. A later delegation invalidates the prior request, including
  a delayed reply with identical text. The one-shot study then stops.
  A change of audio epoch alone does not cancel a task.
- Agent-Venus receives the delegated task and current image, retained prior
  views, actual tool calls and restricted device receipts. It chooses a
  single next tool. It receives no script, answer key, table file, OCR,
  task transcript or control coordinates. The actor allows at most eight
  proposals. Pi validates the model's arguments and owns device dispatch.
  The latest image after each action must come from a newer capture.
  No prose is converted to a tool.
- The same NetSurf and Mousepad backend captures at 10 Hz. Agent-Venus
  samples a still at each step. Live takes audio only. This differs from
  sending all ten images per second to MiniCPM-o in A-X/B-X. Other
  differences include the planner prompt, per-step HTTP requests, tool
  history, model sampling, reply protocol and number of GPUs. Therefore
  wall times describe configurations, not causal model effects.
- The independent local judge checks the original waveform hash, credential-free
  task identity and revision, a fresh frame for each step, actual Pi and
  device receipts, correct saved bytes and an explicit finish with the
  document unchanged. Accepted voice chunks must equal submitted and
  processed chunks. No late writes are allowed. Accuracy is for one
  restricted transfer task. It says nothing about free pointer control,
  meeting-room speech, full multi-turn recovery or an untouched macOS run.

## Reproduction

Stage a new physical directory for each joint deployment. Retain the private
namespace, container tag and dedicated lab root from the deployment guide.
Use the existing verified read-only model directories, private Python
environments, signed desktop dependencies, locked project and source.json
from the X11 study. Supply only the actor files to the disposable container.
The local collectors, original judgment keys and old results stay outside.
Make sure the standalone probes have already relinquished their devices.

```sh
export nsp root tag LAB_JOIN=join-c1
umask 077
mkdir "$LAB_JOIN"
mkdir "$LAB_JOIN"/{desk,link}
cp -ar desk/{project,pinned,desktop.lock,source.json} "$LAB_JOIN/desk/"
cp venus.sh "$LAB_JOIN/venus.sh"
cp desk.sh "$LAB_JOIN/desk/"
cp joined.cjs joined_voice.py venus-channel.cjs wire.cjs desk-run.cjs xdesk.py \
  "$LAB_JOIN/desk/project/benchmarks/llada-live/"
bash start_live.sh venus >"$LAB_JOIN/venus.log" 2>&1 &
```

Wait for the private Venus socket and confirm the two allocated GPU
workers are visible under the guarded container. Then start Live with
`bash start_live.sh web >"$LAB_JOIN/live.log" 2>&1 &`. Its admission
guard must select a separate idle device. Both leases require monitoring.
Once its full container ID is verified against the live log, install the
private X11 packages in that container only.

```sh
nerdctl -n "$nsp" exec -e AB_DISPOSABLE=yes "$liveid" bash /lab/desk/desk.sh install
bash joined-run.sh pilot
# Check the unscored pilot before beginning the fixed set.
bash joined-run.sh paired
```

Preserve failures and trace hashes. Collect with
`python3 -B ../../desk-report.py paired-c{1..5}` inside the isolated
desktop folder. Copy the result as JSONL into the worktree's ignored
trace folder and run `node benchmarks/llada-live/joined-score.cjs PATH`
there from the worktree root. Release the specific two containers using
their verified run IDs and confirm memory release.

## Recorded transfer results

Two consecutive blocks shared warm model services. The unscored Web pilot
omitted the request to write and called finish on the unchanged browser.
[Web](joined-web.csv) used the server default. [GUI](joined-gui.csv)
used the official client's GUI preset selection from the status endpoint,
with SHA-256 `72a9bd878b850285e9b851066d33cb8b2ffe4d08bff6971f151ba85851cda5ee`.
Use `bash joined-run.sh gui` after the paired block to repeat this condition.
The first block predates the profile field in the start event. The second
adds the field, preset fetch and readiness check. Neither alters any
desktop action. No session was retried.

| Measure | Web default | Official GUI preset |
| --- | ---: | ---: |
| Complete handoff including destination and write, manual inspection | 4/5 | 5/5 |
| Correct first write / offered | 4/5 | 5/5 |
| Strict success | 4/5 | 5/5 |
| Wrong finish | 1/5 | 0/5 |
| Effects after cutoff | 0 | 0 |
| Accepted audio chunks | 231/231 | 241/241 |
| Planner actions / fresh visual requests | 13/13 | 15/15 |
| First PCM packet, ms | 968 / 1026 (5) | no packets (0/5) |
| Closed delegation, ms | 3005 / 3825 (5) | 2485 / 2491 (5) |
| First verified change, ms | 6521 / 8166 (4) | 6365 / 7478 (5) |
| Correct persistence, ms | 9884 / 11777 (4) | 9657 / 10835 (5) |
| All finish requests read back, ms | 11870 / 13336 (5) | 11095 / 14555 (5) |
| Reported planner input / output tokens | 21509 / 391 | 25772 / 485 |

Times give nearest-rank P50 / P95 from WAV end. Stored times include
trailing silence in the synthesized input. The first Web task only asked
the external agent to look up a value without changing anything. The planner
called finish and the disk remained empty. This is a failure, even though
both models exchanged well-formed data. The same input under the GUI
preset delegated the write as well. These are small, ordered samples, with
the same voice command for materials 3 and 5. No raw frames or private
session IDs are included. The two raw JSONL digests were
`5d600bbc429656e25b4fe8ad98e2585e7ebb5dba7027492286d2c07299ddab15`
and `9b2854717e5d07c1f944f661348e9db932bf3b33fb8954fde53a0d4936d5362c`.

A-X and B-X with the original prompt had faster median first effects
(3909 and 3900 ms) and respectively 1/5 and 2/5 strict successes. Only
C-X GUI closed all five, but it produced no PCM and its median first
effect was 6365 ms. Prefer the GUI preset for further delegation
experiments. There is no basis here to replace the default runtime.
The changed model, task reminders, GPU count, sampled images and protocol
all confound a model-only comparison.

The Web and GUI trial windows took 110 and 114 seconds respectively,
including gaps between processes. Across three H100s this represents
0.187 allocated GPU-hours excluding startup and pilot. An in-service
memory sample was 77517, 77517 and 29073 MiB on the three cards. No peak
memory or billing data was available. Neither isolated service had an
external network. No experiment requests targeted MiniMax M4, Bison or
GLiDE. DSH was used only for out-of-band engineering review.
