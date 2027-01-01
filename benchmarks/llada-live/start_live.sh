#!/usr/bin/env bash
# Separate, bounded Live Thinker service. This exposes no desktop tools.
set -euo pipefail
umask 077
: "${root:?}" "${nsp:?}" "${tag:?}"
[[ "$PWD" = "$root" && "$root" != / && "$nsp" == fd-live-* ]]
[[ -s hfenv/installed.lock && -s livehf/hf/hf_duplex.py ]]
python3 -B - <<'PY'
from models import valid
from pathlib import Path
import json
manifest = json.loads(Path('checkpoints.json').read_text())
live = {name: spec for name, spec in manifest.items() if name.startswith('inclusionAI/LLaDA3.0-Live/')}
if len(live) != 51:
    raise SystemExit("Incomplete Live manifest")
for name, (size, digest, _, _) in live.items():
    if not valid(Path('weights') / name.split('/', 1)[1], size, digest):
        raise SystemExit(f"Live checkpoint not ready: {name}")
PY
device=$(python3 -B gpu_guard.py 1)
[[ "$device" =~ ^[0-9]+$ ]]
echo "Idle device at admission $device"
export nsp
id=$(nerdctl -n "$nsp" run -d --pull never --net none --name "$nsp-live" \
    --gpus "device=$device" --shm-size 8g --ulimit memlock=-1:-1 \
    -v "$root/hfenv:/lab/hfenv" -v "$root/livehf:/lab/livehf:ro" \
    -v "$root/voices:/lab/voices:ro" -v "$root/weights/LLaDA3.0-Live:/weights:ro" \
    -v "$root/live.sh:/lab/live.sh:ro" -w /lab --entrypoint /bin/bash "$tag" /lab/live.sh serve)
[[ "$id" =~ ^[a-f0-9]{64}$ ]]
echo "Started $id"
trap 'nerdctl -n "$nsp" stop -t 5 "$id" >/dev/null 2>&1 || true; nerdctl -n "$nsp" rm "$id" >/dev/null 2>&1 || true' EXIT
nerdctl -n "$nsp" logs -f "$id" &
python3 -Bu monitor.py "$id" "$device" live
