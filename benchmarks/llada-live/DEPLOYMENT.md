# Isolated duplex lab

Run from a private disposable directory on an authorized GPU node. This
recipe requires an operator-approved time window, a dedicated containerd
namespace, a read-only checkpoint and two idle, unallocated H100s.
It does not create a reservation. A scheduler reservation is preferable
on shared infrastructure. Use the operator's scheduler if available.

## A/B shared service

The lab uses SGLang-Omni at `b709d3a1515abbab37357a09f1ccf9c1a66d4654`
with the [FC mask and receipt patches](../../deploy/sglang-omni/README.md).
No short-unit patch. Keep the complete upstream tests in the staged
`omni` directory, including fixtures and the tests imported by the session
suite. Copy `deploy/sglang-omni/test_receipts.py` alongside it. Never edit a
running service tree.

The tested base was a local FlagScale CUDA 13 / Python 3.12 image with
Docker image ID `sha256:0351397cacb4896a482f6168cd73ab3ae16f9513d5596407b6547c7dfb1f9bef`.
The operator provides `root` (absolute private directory), `model` (verified
MiniCPM-o 5.5 directory), `tag` (local image) and `nsp` (new namespace with
prefix `fd-live-`). The lab assumes kubelet's NVIDIA device checkpoint and
nerdctl with NVIDIA support. It refuses to guess when inventory is missing.
Use a new lab directory, copy the scripts and JSON manifests into it and
run the following from that directory.

```sh
set -eu
umask 077
export root model tag nsp
test "$PWD" = "$root"
(cd "$model" && sha256sum -c ../model.sha256) > sha.log
test "$(grep -c ': OK$' sha.log)" = 54
sed -e 's|/path/to/MiniCPM-o-5_5|/weights|g' \
    -e 's/max_sessions: .*/max_sessions: 1/' \
    -e 's/ref_audio_en.wav/ref_audio_zh.wav/g' \
    omni/examples/configs/minicpm_o5_5_duplex_fc.yaml > fc.yaml
printf '\nvision:\n  stack_frames_limit: 10\n' >> fc.yaml
python3 -B fetch.py
curl -fsSL --proto '=https' -o openai_whisper-20250625.tar.gz \
    https://files.pythonhosted.org/packages/35/8e/d36f8880bcf18ec026a55807d02fe4c7357da9f25aebd92f85178000c0dc/openai_whisper-20250625.tar.gz
nerdctl -n "$nsp" run --rm --pull never --net none -v "$root:/lab" \
    --entrypoint /bin/bash "$tag" -c 'python3 -m venv /lab/py'
bash lab.sh install
bash lab.sh check
bash lab.sh probe
bash lab.sh serve
```

The 280 Linux CPython 3.12 wheels use pinned PyPI hashes. Whisper is
imported from a separate verified source distribution by the vocoder.
No Whisper recognition checkpoint is used. The test and service containers
run offline. The FC config uses a Chinese reference, 1,000 ms units,
one session and private loopback port 51386. The launch guard checks
two snapshots five seconds apart. A monitor checks allocations and compute
PIDs every five seconds, stops its own container on conflict and expires
after 30 minutes. This is a bounded test run. No permanent daemon or host
listener is installed.

From the same directory in another shell, after server warmup, run

```sh
nerdctl -n "$nsp" exec "$nsp-omni" /lab/py/bin/python -Bu /lab/smoke.py
```

Optionally pass a synthetic 16 kHz PCM16 mono WAV under /lab. This sends
synthetic motion, counts events and performs no desktop writes. It bypasses
WebRTC and the Pi executor. A passing smoke test cannot be counted as a
desktop task, a live interruption, or an A/B result.

## C/D checkpoint staging

Run `python3 -B models.py` in a private directory with `checkpoints.json`.
This requires explicit authorization for 135,772,307,900 bytes plus working
space. Re-running checks existing files and resumes partial downloads.
The manifest lists the artifact size, the official LFS SHA-256 or Git blob
ID, the per-file ModelScope revision and the upstream Hugging Face revision.
Documentation and Git metadata that differ across mirrors are omitted.
LFS hashes were compared against the pinned official revisions before
staging. The fallback uses those same revisions. Never execute downloaded
code during verification. Review runtime code and license terms before use.
Keep weights, intermediates and raw session logs outside Git.

## Native Live probe

Stage the upstream `hf` and `examples/agent_venus` subtrees from
`4b77a081c4961773ef9ccb68ee59fcdae41bf46e` in `livehf/`, preserving their
licenses. The HF Thinker uses the upstream requirements in a separate venv.
This is the muted GUI delegation path. It does not start Talker or Venus.
Copy the first WAV of each transfer fixture into `voices/input1.wav` to
`voices/input5.wav`. Never send the judge, material or second turns.

```sh
mkdir hfenv
cp live-wheels.json hfenv/wheels.json
cp live_probe.py hfenv/
(cd hfenv && python3 -B ../fetch.py && python3 -B ../fetch.py --verify)
nerdctl -n "$nsp" run --rm --pull never --net none -v "$root:/lab" \
    -w /lab --entrypoint /bin/bash "$tag" /lab/live.sh install
bash start_live.sh
```

In a second shell, wait for `HF_DUPLEX_READY`. Use a new output file.

```sh
nerdctl -n "$nsp" exec "$nsp-live" /lab/hfenv/py/bin/python \
    -Bu /lab/hfenv/live_probe.py > live-probe.jsonl
```

On the experiment checkout, run
`node benchmarks/llada-live/verify_bridge.cjs PATH_TO_TRACE`. The check
compares upstream Bridge decisions to LiveWire. A match does not establish
semantic correctness. Inspect each delegated goal independently, preserving
missing and duplicate calls. The HF endpoint receives 400 ms chunks after
their last sample, while the Omni path uses 20 ms packets and images. These
are service probes with different modalities and prompts.

The base image includes cuDNN 9.25. The Thinker environment pins cuDNN
9.20. During convolution the older runtime loaded the extra 9.25 tensor IR
engine and failed with `CUDNN_STATUS_SUBLIBRARY_VERSION_MISMATCH`.
Preloading 9.25 also failed to resolve a cuBLASLt symbol. In the private
writable overlay only, `live.sh` moves the two unmatched plugins out of the
loader path before Python starts. A BF16 Conv2d probe then passed with
cuDNN still enabled. Do not run the container entry point on a host.

## Venus runtime preparation

The local 0.33 image did not register `Qwen4MoeForConditionalGeneration`
with the two qwen4 parsers. Use the 0.36.0 wheel manifest in a dedicated
environment. The package checker validates the registry and both parser
names before any GPU load. Keep this environment separate from both
Thinkers. Reuse a local wheel only if filename, size and SHA-256 all match.

```sh
mkdir v36
cp venus-wheels.json v36/wheels.json
(cd v36 && python3 -B ../fetch.py && python3 -B ../fetch.py --verify)
nerdctl -n "$nsp" run --rm --pull never --net none -v "$root/v36:/lab/v36" \
    -v "$root/venus.sh:/lab/venus.sh:ro" -w /lab --entrypoint /bin/bash \
    "$tag" /lab/venus.sh install
```

Review the pinned checkpoint code before starting. The Qwen4 chat
encoder requires the official launcher's `--trust-remote-code` flag. The
offline environment selects Triton for GDN and MoE, disables FlashInfer
downloads and CUDA graphs, and uses the checkpoint's native tokenizer.
Keep launches staggered until each admitted GPU shows a compute process.
Two simultaneous checks can identify the same idle device.

The offline service command in `venus.sh` requests two-way tensor
parallelism. Record this as a departure from the one-device upstream
launcher if used. A successful installation alone does not establish
model compatibility. Never start it on partially downloaded weights.

The optional `bash start_live.sh venus` path verifies every pinned Venus
artifact again, admits two idle GPUs, and exposes only container loopback.
The tested image required a visible GPU even for the vLLM CLI version check.

## Software playout diagnostic

Use the upstream `web` subtree at the same commit alongside `livehf/hf`.
Render the standard fixture WAVs, then copy both turns for all five
backchannel and interrupt cases into `voices/` as `backchannel1-1.wav`,
`backchannel1-2.wav`, etc. The names are visible only to the input driver.
For Web mode add the six TTS dependencies to their own target directory.

```sh
mkdir tts
cp tts-wheels.json tts/wheels.json
cp overlap.py hfenv/
(cd tts && python3 -B ../fetch.py && python3 -B ../fetch.py --verify)
nerdctl -n "$nsp" run --rm --pull never --net none \
    -v "$root/hfenv:/lab/hfenv" -v "$root/tts:/tts:ro" --entrypoint /bin/bash \
    "$tag" -c '/lab/hfenv/py/bin/python -m pip install --disable-pip-version-check --no-index --no-deps --target /lab/hfenv/tts /tts/wheels/*.whl'
bash start_live.sh web
```

Wait for the upstream loopback server on port 18884. From a second shell

```sh
nerdctl -n "$nsp" exec "$nsp-live" /lab/hfenv/py/bin/python -Bu /lab/hfenv/overlap.py > overlap.log
python3 -B overlap_stats.py overlap.log
```

The standard HF Web preset runs with delegation preview only. Each session
receives 55 consecutive 400 ms chunks. An output packet schedules the second
WAV 250 ms after the start of simulated playout. The checker confirms that
audio actually covered that time. A software sink advances acknowledgements
by sample count. A server cancellation only indicates a shift to listening.
It does not identify the user's intent or measure sound pressure. This probe
does not enable the optional FlagDive local hold.

## One-turn Venus localization check

Copy the upstream `examples/agent_venus/contract.py` into `v36/`. Under
`v36/codebook/osworld-verified` place the two public contract files from
[Agent-Venus d7ea1fa](https://github.com/inclusionAI/Agent-Venus/tree/d7ea1fa7e4b6bb62796eea1857d590e5d517fa60/codebook/osworld-verified).
The client checks both hashes from the upstream contract. Put
`venus_probe.py` and `targets.py` in `v36/`. When the offline Venus server is ready, run

```sh
nerdctl -n "$nsp" exec "$nsp-venus" /lab/v36/py/bin/python -Bu /lab/v36/venus_probe.py
```

This uses an isolated, seeded synthetic image with one target and five
distractors. The evaluator alone sees the ground truth rectangle. Only
the first proposed tool is scored against the native 0–999 coordinate
system. A proposal is never dispatched. The diagnostic uses a text command
and no speech. Do not count it as a click, a completed desktop task or a
combined upstream Live + Venus trial.
