#!/usr/bin/env bash
# Private, pre-staged lab only. The service has no host port or external route.
set -euo pipefail
umask 077
: "${root:?}" "${nsp:?}" "${tag:?}" "${model:?}"
[[ "$PWD" == "$root" && "$root" != / && "$nsp" == fd-live-* && "$model" == /* ]]
[[ -f "$model/assets/ref_audio_zh.wav" && "$(grep -c ': OK$' sha.log)" = 54 ]]
opts=(--pull never --net none -v "$root:/lab" -v "$model:/weights:ro" -w /lab --entrypoint /bin/bash)
case "$1" in
  install) python3 -B fetch.py --verify; name="$nsp-install" ;;
  check) name="$nsp-check" ;;
  probe|serve)
    gpus=$(python3 -B gpu_guard.py)
    [[ "$gpus" =~ ^[0-9]+,[0-9]+$ ]]
    echo "Idle devices at admission $gpus"
    opts+=(--gpus "\"device=$gpus\"" --shm-size 24g --ulimit memlock=-1:-1)
    name="$nsp-omni"
    if [[ "$1" = probe ]]; then
      exec nerdctl -n "$nsp" run --rm "${opts[@]}" --name "$nsp-probe" "$tag" -c 'nvidia-smi -L'
    fi
    if [[ -n "${AB_DIRECTORY:-}" ]]; then
      [[ "$AB_DIRECTORY" =~ ^ab-[a-z0-9-]+$ && -d "$root/$AB_DIRECTORY/desk/project" ]]
      opts+=(-v "$root/$AB_DIRECTORY/desk:/lab/desk")
      if [[ "${AB_FC_AUDIT:-}" == yes ]]; then
        src=sglang_omni/models/minicpm_o/session_adapters.py
        [[ -f "$root/$AB_DIRECTORY/session_adapters.py" && ! -e "$root/$AB_DIRECTORY/raw.jsonl" ]]
        opts+=(-v "$root/$AB_DIRECTORY/session_adapters.py:/lab/omni/$src:ro"
               -e PYTHONDONTWRITEBYTECODE=1 -e PYTHONPYCACHEPREFIX=/tmp/ab-pyc
               -e "FD_LIVE_AUDIT=/lab/$AB_DIRECTORY/raw.jsonl")
      fi
    fi
    export nsp
    id=$(nerdctl -n "$nsp" run -d "${opts[@]}" --name "$name" "$tag" /lab/serve.sh serve)
    [[ "$id" =~ ^[a-f0-9]{64}$ ]]
    echo "Started $id"
    trap 'nerdctl -n "$nsp" stop -t 5 "$id" >/dev/null 2>&1 || true; nerdctl -n "$nsp" rm "$id" >/dev/null 2>&1 || true' EXIT
    nerdctl -n "$nsp" logs -f "$id" &
    python3 -Bu "${LAB_MONITOR:-monitor.py}" "$id" "$gpus"
    exit
    ;;
  *) exit 2 ;;
esac
exec nerdctl -n "$nsp" run --rm "${opts[@]}" --name "$name" "$tag" /lab/serve.sh "$1"
