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
