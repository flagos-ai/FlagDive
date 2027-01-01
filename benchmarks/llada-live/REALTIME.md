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
