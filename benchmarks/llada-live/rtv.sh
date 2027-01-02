#!/usr/bin/env bash
# Executed in the isolated, offline container only.
set -euo pipefail
umask 077
cd /lab/rtv
export HF_HUB_OFFLINE=1 HF_DATASETS_OFFLINE=1 HF_HOME=/tmp/rtv-hf
export XDG_CACHE_HOME=/tmp/rtv-cache PYTHONNOUSERSITE=1 DO_NOT_TRACK=1
export OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=4 MKL_NUM_THREADS=2
export PIP_DISABLE_PIP_VERSION_CHECK=1
if [[ "$1" == install ]]; then
    [[ ! -d py ]]
    python3 -m venv py
    py/bin/python -m pip install --no-index --no-cache-dir --no-deps wheels/*.whl
    py/bin/python -m pip check
    py/bin/python -m pip freeze >installed.lock
    exit 0
fi
case "$1" in
    rtv) flags=() ;;
    rtv-thinker) flags=(--thinker) ;;
    *) exit 2 ;;
esac
site=$PWD/py/lib/python3.12/site-packages
for so in "$site"/nvidia/*/lib; do
    export LD_LIBRARY_PATH="$so:${LD_LIBRARY_PATH:-}"
done
exec py/bin/python -Bu rtv_probe.py "${flags[@]}"
