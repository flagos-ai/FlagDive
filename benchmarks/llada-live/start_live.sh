#!/usr/bin/env bash
# Isolated service launch. Verify all model files before admitting GPU work.
set -euo pipefail
umask 077
: "${root:?}" "${nsp:?}" "${tag:?}"
[[ "$PWD" = "$root" && "$root" != / && "$nsp" == fd-live-* ]]
mode=${1:-serve}
assets=$root
case "$mode" in
  rtv|rtv-thinker)
    role=rtv
    repo=Realtime-Venus-Omni-1.5
    count=1
    assets=$root/rtv
    [[ -s rtv/installed.lock && -s rtv/rtv_probe.py && -s rtv/targets.py ]]
    opts=(-v "$root/rtv/py:/lab/rtv/py:ro" -v "$root/rtv/rtv_probe.py:/lab/rtv/rtv_probe.py:ro"
          -v "$root/rtv/targets.py:/lab/rtv/targets.py:ro")
    ;;
  serve|web|probe)
    role=live
    repo=LLaDA3.0-Live
    count=1
    [[ -s hfenv/installed.lock && -s livehf/hf/hf_duplex.py ]]
    opts=(-e FD_LIVE_DISPOSABLE=1 -v "$root/hfenv:/lab/hfenv" -v "$root/livehf:/lab/livehf:ro")
    ;;
  venus)
    role=venus
    repo=Agent-Venus-35BA3B
    count=2
    [[ -s v36/installed.lock ]]
    mode=serve
    opts=(-v "$root/v36:/lab/v36")
    ;;
  *) exit 2 ;;
esac
entry=$root/$role.sh
# The optional joined arm uses one vLLM Unix socket. Neither service
# can reach a network or any other desktop. Refuse stale run folders.
if [[ "$mode" = probe ]]; then
    [[ "${LAB_JOIN:-}" =~ ^join-[a-z0-9]+$ && -s "$root/$LAB_JOIN/lane_probe.py" && -s "$root/$LAB_JOIN/lane.json" ]]
    entry=$root/$LAB_JOIN/live.sh
    opts+=(-v "$root/$LAB_JOIN:/lab/probe:ro")
elif [[ -n "${LAB_JOIN:-}" ]]; then
    [[ "$LAB_JOIN" =~ ^join-[a-z0-9]+$ && -d "$root/$LAB_JOIN/link" ]]
    case "$role" in
      venus)
        [[ ! -e "$root/$LAB_JOIN/link/venus.sock" ]]
        opts+=(-v "$root/$LAB_JOIN/link:/link" -e LAB_JOIN=yes -e FD_GRAPH="${FD_GRAPH:-}"
               -e FD_VENUS_MM="${FD_VENUS_MM:-default}")
        entry=$root/$LAB_JOIN/venus.sh
        ;;
      live)
        [[ "$mode" = web && -S "$root/$LAB_JOIN/link/venus.sock" ]]
        if [[ "${LAB_SPLIT:-}" == yes ]]; then
          [[ -s "$root/$LAB_JOIN/livehf/hf/split_web.py" ]]
          entry=$root/$LAB_JOIN/live.sh
          opts=(-e FD_LIVE_DISPOSABLE=1 -e LAB_SPLIT=yes -v "$root/hfenv:/lab/hfenv"
                -v "$root/$LAB_JOIN/livehf:/lab/livehf:ro")
        fi
        opts+=(-v "$root/$LAB_JOIN/link:/link:ro" -v "$root/$LAB_JOIN/desk:/lab/desk"
               -v "$root/py:/lab/py:ro" -v "$root/fc.yaml:/lab/fc.yaml:ro")
        ;;
      *) exit 2 ;;
    esac
fi
python3 -B - "$repo" "$assets" <<'PY_CHECK'
import sys
from models import valid
from pathlib import Path
import json
assets = Path(sys.argv[2])
manifest = json.loads((assets / 'checkpoints.json').read_text())
repo = sys.argv[1]
files = {name: spec for name, spec in manifest.items() if name.startswith('inclusionAI/' + repo + '/')}
if len(files) != {'LLaDA3.0-Live': 51, 'Agent-Venus-35BA3B': 163, 'Realtime-Venus-Omni-1.5': 85}[repo]:
    raise SystemExit("Incomplete model manifest")
for name, (size, digest, _, _) in files.items():
    if not valid(assets / 'weights' / name.split('/', 1)[1], size, digest):
        raise SystemExit(f"Checkpoint not ready: {name}")
print('Verified', repo, len(files))
PY_CHECK
# A worker can take a minute to initialize CUDA. Hold per-slot locks in
# the launching shell from admission through container cleanup.
helpers=$(dirname "$0")
source "$helpers/lease.sh"
available=$(python3 -B "$helpers/gpu_guard.py" --candidates)
claim_slots "$root" "$count" "$available"
if [[ "$count" = 1 ]]; then
    [[ "$device" =~ ^[0-9]+$ ]]
    devices="device=$device"
else
    [[ "$device" =~ ^[0-9]+,[0-9]+$ ]]
    devices="\"device=$device\""
fi
echo "Idle devices at admission $device"
export nsp
id=$(nerdctl -n "$nsp" run -d --pull never --net none --name "$nsp-$role" \
    --gpus "$devices" --shm-size 16g --ulimit memlock=-1:-1 "${opts[@]}" \
    -v "$root/voices:/lab/voices:ro" -v "$assets/weights/$repo:/weights:ro" \
    -v "$entry:/lab/$role.sh:ro" -w /lab --entrypoint /bin/bash "$tag" "/lab/$role.sh" "$mode")
[[ "$id" =~ ^[a-f0-9]{64}$ ]]
echo "Started $id"
trap 'nerdctl -n "$nsp" stop -t 5 "$id" >/dev/null 2>&1 || true; nerdctl -n "$nsp" rm "$id" >/dev/null 2>&1 || true' EXIT
nerdctl -n "$nsp" logs -f "$id" &
python3 -Bu "${LAB_MONITOR:-monitor.py}" "$id" "$device" "$role"
