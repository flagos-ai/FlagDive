# Realtime-Venus-Omni-1.5 diagnostic

This separate condition uses the [official checkpoint and usage examples](https://huggingface.co/inclusionAI/Realtime-Venus-Omni-1.5/blob/e3ec33e5339a067bf4978b819f0452c3e25eb4d8/README.md)
and [native protocol](https://huggingface.co/inclusionAI/Realtime-Venus-Omni-1.5/blob/e3ec33e5339a067bf4978b819f0452c3e25eb4d8/thinker_stream.py).
[Mode selection](https://huggingface.co/inclusionAI/Realtime-Venus-Omni-1.5/blob/e3ec33e5339a067bf4978b819f0452c3e25eb4d8/duplex.py)
matters. Use `pa` for audiovisual delegation. The `omni` mode masks the
delegate start token and is used separately for visual questions.

## Reproduce

Use the private lab in [DEPLOYMENT.md](DEPLOYMENT.md) and an idle H100.
Run only after reviewing the pinned Python model code. The network-disabled
container has read-only access to the checkpoint, synthetic inputs and probe
code. Use the scripts from this directory and the same 25 WAV files as the
Live experiments. Keep the operator's other model directories unchanged.

```sh
set -eu
umask 077
test "$PWD" = "$root"
export nsp root tag
mkdir rtv
cp realtime-checkpoint.json rtv/checkpoints.json
cp rtv-wheels.json rtv/wheels.json
cp rtv_probe.py targets.py rtv/
(cd rtv && python3 -Bu ../models.py && python3 -Bu ../fetch.py && python3 -B ../fetch.py --verify)
nerdctl -n "$nsp" run --rm --pull never --net none --name "$nsp-rtvinstall" \
  -v "$root/rtv:/lab/rtv" -v "$root/rtv.sh:/lab/rtv.sh:ro" \
  -w /lab --entrypoint /bin/bash "$tag" /lab/rtv.sh install
bash start_live.sh rtv > rtv-run.log 2>&1
python3 -B rtv_stats.py rtv-run.log
node verify_rtv.cjs rtv-run.log
```

The probe uses BF16, SDPA, Transformers 4.57.1, CUDA 12.8 PyTorch 2.10 and
the stock Thinker, Talker, voice reference, prompt and sampling settings.
Each session resets the native seed. Repeats of the same WAV are not
independent samples. Do not estimate generalization from these runs.

## Measurements

- Five transfer trials receive the same Mandarin PCM as the two earlier
  probes. Each 500 ms chunk has 8,000 samples and one image. The driver
  generates the last frame of each five-frame interval from the moving
  square formula. Actual visual input is 2 Hz. No desktop, transcript,
  answers, tool results, or additional classifier are connected.
- Ten 22-second overlap trials use the Live fixtures. Inject the second WAV
  250 ms after the first eligible packet begins on a software sink. Report
  overlap misses, no-trigger and incomplete cases separately. Clear the sink
  on a native interrupt, dropping any PCM produced at that boundary. This
  differs from Live's server-generated Web cancellation. An interrupt can
  arrive after the queue drains. A packet is not proof of audible speech.
- Five separate `omni` trials use silence, a seeded static image matching
  the Agent-Venus diagnostic and a text question at 3.5 s. Score the row
  and column in the response. There is no coordinate dispatch or GUI. Do
  not compare row/column accuracy directly with proposed click accuracy.
- Measure time after preparation on the client monotonic clock. Report
  first packet and closed call separately from the WAV end, including
  trailing silence. Step time includes prefill and generation. The first
  trial retains any lazy initialization. Missed deadlines remain visible.
- Only `chunk.calls` supplies IDs and goals. [RealtimeWire](rtv-wire.cjs)
  allows one structured `ask_backend` candidate from a bound session. It
  rejects stale calls spanning a generation boundary. A verified completion
  can produce one matching `reply_to` for the next prefill. Completion
  and revision fencing are tested offline. No call is executed in this probe.

## Speech probe outcomes

[Individual results](rtv.csv) include the first cold session. All 85 files
(20,882,605,971 bytes) came from ModelScope and matched the pinned HF
manifest. All 92 wheels passed SHA-256 and offline dependency checks. The
speech run used one previously idle H100 with network disabled. None of the
clients requested M4, Bison or GLiDE. This is scoped to these experiments.

| Measure | n | P50 ms | P95 ms |
| --- | ---: | ---: | ---: |
| WAV end to first PCM packet, transfer | 5 | 3,128.53 | 3,144.59 |
| WAV end to closed request, transfer | 5 | 4,551.36 | 4,577.30 |
| All audiovisual steps | 560 | 221.24 | 679.63 |
| Steps returning an actual call | 14 | 1,640.05 | 1,835.26 |
| Injected stop speech to first containing prefill | 5 | 869.90 | 2,138.47 |
| Injected stop speech to local gate, offline replay | 5 | 55.19 | 68.50 |

Percentiles use nearest rank. All 120 transfer chunks arrived, with five
valid handoffs preserving the object, source, destination and ID-only
constraint on inspection. Inputs 3 and 5 repeat the same recording.
Across the complete 560 chunks, 94 exceeded 500 ms, including every step
with a handoff. Worst step time was 2,840 ms and maximum observed send
lag was 3,476 ms. The first session's preparation took 24,731 ms after
a 6.20 s model load. Speech-session peak PyTorch allocated memory was
23,835 MiB and reserved memory reached 24,556 MiB.

All ten follow-ups overlapped queued PCM. Backchannels triggered zero
native interrupt events in five trials. Explicit silence requests cleared
nonempty playout queues in 2/5 at 1,661 and 2,706 ms. Both were followed
by more PCM. Three requests did not trigger any clear. No claim about
whether the assistant actually went silent can be made from an interrupt
flag. There was no speaker or desktop.

- In interrupt 1, assistant text claimed that four lines were added despite
  receiving no success feedback. In interrupt 5, assistant text named
  `ask_backend` **before** the call. Neither text was used as an action.
  No particular spoken phoneme was inferred from text.
- Interrupt 3 repeated the identical handoff under a new ID seven seconds
  after the first. Backchannel 5 and interrupt 4 did not delegate at all.
  Several calls garbled the request to explain while working. No overlap
  trial counts as an independently completed document.
- Offline, replaying the same PCM against the existing 20 ms speech gate
  would have held audio during all ten overlaps, including all five
  backchannels. This gate is useful for a reversible hold, never semantic
  cancellation. [Replay measurements](rtv-gate.csv) exclude microphone,
  echo, real scheduling and hardware output. Run `node overlap_gate.cjs
  rtv-run.log` in the worktree with the original fixture WAV files.
- Offline protocol replay yielded 12 planning candidates from 14 native
  calls. One repeated goal and one call after a native interrupt without
  reauthorization were excluded. The caller must bind the next authorized
  utterance explicitly. The default desktop policy suppressed all 50 raw
  packets. Only independent verified completion can speak on a separate
  channel. This removes progress speech too. With `--preamble`, 24 packets
  passed and 26 were fenced. Preamble mode is diagnostic because it can
  leak unverified statements. The live probe used neither filter.
- The SHA-256 of the 15 sessions' JSON lines starting with the case field,
  concatenated in run order, is
  `466fc937a8bdafa30d12713a5116fa01cd475e62f7b77653dc5edde6c9b7c5fb`.

For the independent Thinker-only variant run `bash start_live.sh rtv-thinker`
after releasing the first GPU. Use a fresh log, then pass `--thinker` to
both analysis scripts. The five transfer trials retain the same inputs,
500 ms cadence and pa prompt. The optional callback only records time.

## Visual question results

These trials are independent from the speech handoffs. The question asked
for a row and column (one-based, counting from the top left). Images were
960 by 600. Only three of six cells were sampled across five random seeds,
so a score of 3/5 gives very little coverage. All five responses were
complete and no coordinate was clicked.

| Seed | Target | Reported | First text after question ms | Last text ms |
| ---: | --- | --- | ---: | ---: |
| 0 | 2,1 | 2,1 | 643 | 3346 |
| 1 | 1,2 | 2,3 | 625 | 3332 |
| 2 | 1,1 | 1,1 | 631 | 3352 |
| 3 | 1,2 | 1,2 | 628 | 3318 |
| 4 | 1,2 | 2,2 | 634 | 3347 |

Seed 1 and seed 4 were misses. Seed 3 had the same target cell and
succeeded. Predicted positions were never passed to an executor.

## Disabling synthesis

[Thinker-only transfer trials](rtv-thinker.csv) ran after the full probe
released the same physical H100. They yielded five correct `ask_backend`
requests in 120 steps. The native call content and zero-based request
chunks (19, 20, 20, 19, 20) matched their paired speech runs. There were
no PCM packets. The callback preceded the observed step result by only
0.12–0.13 ms. Peak allocated memory was 18,829 MiB.

| Path | Closed / offered | WAV end to close P50 / P95 ms | Steps over 500 ms |
| --- | ---: | ---: | ---: |
| Thinker + Talker | 5/5 | 4,551 / 4,577 | 20/120 |
| Thinker only | 5/5 | 4,212 / 4,245 | 5/120 |

All five silent deadline misses were call-producing steps, taking
1,370–1,409 ms each. The decrease in median latency was 339 ms (7.5%).
For an example, the second recording ended at 7,658 ms. Native delegation
did not close until chunk 20, whose samples only became available at
10,500 ms. This cost 2,842 ms before another 1,403 ms of step time.
The above timing alone cannot isolate the cost of the decoder, template,
scheduling or token budget. Synthesizing speech explains only part of the
delay. Tests were sequential and the seed and stock tool menu were fixed.
The SHA-256 of the Thinker-only case lines is
`5a6ff2f47afde78d53d8fa060c584d772c003fa955471bf76e6bfab5bd7d6ede`.

## Recommendation

Keep this adapter experimental. Use a separate low-latency gate for speech
onset. Preserve work until a semantic decision authorizes a change. Bind a
single planner handoff to each authorized utterance. Keep completion speech
on the verified result path. The [earlier checks](PROBES.md) gave faster
handoffs with MiniCPM-o and Live on these five recordings, with different
prompts, protocols, timing and modalities. No matched desktop trial or
physical interruption experiment was run here. Do not use these numbers to
rank model quality.
