# Do route suggestions help B+ finish desktop tasks?

Keep unranked B+ as the default. Both optional workers answered quickly. The extra suggestions did not establish a completion advantage. The rankers were given very little task state, so the result applies to this specific integration.

| Arm | Success before replay | Final exact file | Replays | Mean window (s) | Mean type (s) | Median type (s) | Mean file observed (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| base (B+) | 8/10 | 10/10 | 2 | 7.47 | 12.48 | 8.83 | 46.14 |
| bison | 7/10 | 9/10 | 3 | 10.55 | 14.38 | 6.86 | 48.49 |
| glide | 6/10 | 10/10 | 4 | 9.66 | 19.27 | 16.15 | 53.08 |
| focus-note | 7/10 | 8/10 | 2 | 4.66 | 9.67 | 6.43 | 43.82 |
| direct | 0/10 | 0/10 | 10 | 10.61 | — | — | — |

Type and file times use only verified successes. Window means use all available first changes, including on failed tasks. Only six short-description runs had a qualifying window change. All 50 attempts had zero M4 request delta and confirmed teardown. None of the successful files met the 20-second persistence check from the posted write. The roughly 33-second delay from posting input to observing persisted bytes was outside model inference.

### Why the extra model did not solve stalls

- In Bison excerpt trials 2 and 3, a fresh `open_text` arrived before speech ended. The controller immediately rejected the request. The model made no further call until the recorded instruction replayed. A rejected call cannot safely be executed later without reconsidering the full instruction and checking the current target.
- In Bison three-app trial 4, the ranker suggested Safari at 15.959 s from trial clock start. The receipt was acknowledged at 16.467 s. Replay began at 29.160 s. The model finally issued the Safari call at 41.584 s, but the session reached the deadline without a write. All 550 frames were accepted. A correct hint and an acknowledged tool result did not ensure another decision.
- The separate unranked `--direct` experiment shortened descriptions and removed repeated context. It produced no verified writes. Some calls supplied literal placeholder names or differently cased targets. A follow-up retained the original context and appended only “切换时自动读取当前窗口，无需再次聚焦它。” to the focus description. One attempt used an invalid destination and one wrote incorrect text. Neither variant was promoted.

### Decision service coverage

| Model | Live trials with responses | Requests answered | Choices | Median inference | Median round trip | Synthetic correct |
| --- | ---: | ---: | --- | ---: | ---: | ---: |
| Bison 31B | 10/10 | 16/16 | 15 review, 1 focus Safari | 72.04 ms | 224.5 ms | 32/32 |
| GLiDE-9B | 10/10 | 12/12 | 12 review | 90.17 ms | 244 ms | 29/32 |

The three primary arms received and accepted 2,420/2,420 (base), 2,880/2,880 (Bison) and 3,100/3,100 (GLiDE) video slots, averaging approximately 10 Hz. This includes masked transition frames. It does not imply ten model decisions per second. The base and GLiDE arms finished both tasks five times each. Bison finished five excerpts and four three-app tasks. Bison had a lower median time to type among successes, a higher mean and a timeout. No stale submissions were flagged. Both workers returned the same synthetic answers on a separate rerun.

The synthetic cases contain explicit task state and use a different choice set. They measure routing on a small hand-built test, not desktop completion. The next test should separate receipt timing from planning. When a premature action is rejected, ask for a fresh decision after speech ends and validate current grants and foreground again. Never queue an old write for unconditional execution.

## Method

The [trial table](../bench/next-action/trials.csv) includes five attempts per task and configuration. Each attempt started in Finder with newly randomized material. In `three`, the agent had to combine a Finder filename and a Safari label in TextEdit. In `excerpt`, it had to open the only text file and copy its six-digit pickup code into the draft. Both used scoped Accessibility access in native apps. These results do not measure vision-only control.

We used the same two Mandarin recordings across arms without transcript hints. MiniCPM-o 5.5 received live, allowlisted SCStream window video through VideoToolbox H.264 and WebRTC at 10 Hz. The controller could replay the request once in the same session after inactivity. No human microphone, Skydive or external planner was involved. Pi checked each action. The optional ranker saw only available routes, window aliases, which ones had been seen and a text-presence bit. It never saw the task, media, file contents, actual arguments or judge. It could only suggest a route after a successful read. A missed first call therefore lies outside its reach.

The unranked baseline and short-description experiment alternated. The focus-note variant and then the two GPU arms ran in separate blocks. The input draws differ. Small samples, recording injection and time-of-run effects limit comparisons. Earlier probes with accumulated windows are excluded. See [the B+ runner](scoped-comparison.md) for grant and scoring details.

- Times start at the end of the original utterance. Window latency ends at the first usable non-Finder frame after a submitted action. Type latency ends at the posted input. The CSV retains unsuccessful attempts and empty fields for missing events.
- Final success requires a valid stream and tool sequence, exact editor readback and matching file bytes before window cleanup and on independent rescore. The historical early checks stay separate. The runner can exit nonzero on a slow autosave even when the later file matches.
- The harness never pressed Save. It recorded the time it observed exact bytes, which can include polling delay. It checked ownership before closing its windows. The comparison used the controller and cleanup from commit `52f02a2`. The focus-note variant changed only the extra wording in the tool description. No changes to the installed desktop panel were made.
- Replay denotes recovery within the original session. A decision with choice `review` suggests checking evidence. Inference and round-trip lists in the CSV are ordered by call, separated by pipes. The table omits all paths, input values, output text, screenshots, wire IDs and recordings.

## Reproduce the optional worker

Use a dedicated private GPU environment. The Mac and the base Pi harness require no model-serving dependencies. We used one H800 80 GB per model, BF16 weights, Python 3.12, PyTorch 2.14 with CUDA 13 and Transformers 5.20.2. The vLLM image provided the Python environment. Inference ran through the Python worker. Observed GPU memory in use was about 63 GiB for Bison and 17.4 GiB for GLiDE.

| Socket model | Snapshot directory | Upstream revision |
| --- | --- | --- |
| bison | [bison-1](https://huggingface.co/baselabs/bison-1) | c76ff8c168309eb0587812920dabfe090a030d0e |
| glide | [GLiDE-9B](https://huggingface.co/fastino/GLiDE-9B) | eff5e5ff7d69e005f5cc0b1e2bc4ae07561f811e |

Review the upstream licenses before use. Built with Fastino GLiDE. The repository distributes no weights or upstream model code. We retrieved weight shards through ModelScope and checked them against the pinned upstream file hashes. Verify every file independently, including executable GLiDE Python files, before writing the revision into a file named `VERIFIED` in each snapshot. The launch guard checks this marker only. Use a trusted, immutable snapshot.

Bison uses a local text adapter for a single multiple-choice question, with block-bidirectional full attention, causal sliding attention, uppercase letter rows of the output head and final softcapping. See the [community implementation notes](https://huggingface.co/pratikgx/bison-1-MLX-4bit). Hosted parity is untested. GLiDE uses its supplied text engine with vision disabled and the reference PyTorch path. The published worker adds stricter packet validation and uses the last query boundary for repeated text. The measured inputs each contained a single query boundary.

Set `MODEL` to `bison` or `glide`, `SNAPSHOT` to the corresponding absolute directory, `GPU` to a reserved, idle device index and `RUNTIME` to a new private absolute directory. Start one instance per GPU. The runtime directory must be writable by the container user. The socket is private to that user.

```sh
mkdir -m 700 "$RUNTIME"
docker run --rm --network none --gpus "device=$GPU" --read-only \
  --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp:rw,size=2G \
  --shm-size=1g -e HOME=/tmp -e OMP_NUM_THREADS=3 -e HF_HUB_OFFLINE=1 \
  -e TRANSFORMERS_OFFLINE=1 -v "$SNAPSHOT:/models/$(basename "$SNAPSHOT"):ro" \
  -v "$RUNTIME:/io" -v "$PWD/scripts/decision-worker.py:/runner.py:ro" \
  --entrypoint python3 vllm/vllm-openai:v0.33.0 -Bu /runner.py "$MODEL"
```

Expose only `$RUNTIME/$MODEL.sock` through an authorized private Unix socket forward. Set `SOCKET` to its absolute local path. Our round trips included the private relay. The 32 synthetic multiple-choice cases exercise the decision socket without any macOS input. The first line of the options file is a human-readable heading. The worker supplies its own instruction.

```sh
python3 -B bench/next-action/check.py "$MODEL" "$SOCKET"
```

For real desktop trials, build the native helpers, use an isolated unlocked macOS desktop and provide a matching 16 kHz mono PCM16 task recording. Choose a fresh output path for every trial. Omit both ranker flags for the default B+ control. Check the separate M4 counters before and after each run and stop if window cleanup cannot be verified.

```sh
node scripts/smoke-pixels.cjs --group B+ --recover --auditDisk \
  --task "$TASK" --wav "$WAV" --out "$NEW_DIR" \
  --ranker "$MODEL" --decisionSocket "$SOCKET"
python3 -B scripts/score-pixels.py "$NEW_DIR"
```
