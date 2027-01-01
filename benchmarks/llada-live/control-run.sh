#!/usr/bin/env bash
# Inside only the isolated Live lab with an idle Web worker.
set -euo pipefail
umask 077
[[ "${AB_DISPOSABLE:-}" == yes && -f /lab/livehf/hf/hf_duplex.py ]]
cd /lab/desk/control
[[ -f control_probe.py && -d inputs ]]
[[ $(nvidia-smi --query-gpu=memory.free --format=csv,noheader,nounits) =~ ^[0-9]+$ ]]
(( $(nvidia-smi --query-gpu=memory.free --format=csv,noheader,nounits) > 38000 ))
export HF_HUB_OFFLINE=1 HF_DATASETS_OFFLINE=1 HF_HOME=/lab/hfenv/cache
export PYTHONNOUSERSITE=1 PIP_DISABLE_PIP_VERSION_CHECK=1 PYTHONPATH=/lab/livehf/hf
export OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=4 MKL_NUM_THREADS=2
export PATH=/lab/hfenv/py/bin:/usr/local/cuda/bin:$PATH CUDA_HOME=/usr/local/cuda
site=/lab/hfenv/py/lib/python3.12/site-packages
export LD_LIBRARY_PATH="$site/nvidia/cu13/lib:$site/nvidia/cudnn/lib:$site/nvidia/nccl/lib:$site/nvidia/cusparselt/lib:$site/nvidia/nvshmem/lib:${LD_LIBRARY_PATH:-}"
exec /lab/hfenv/py/bin/python -Bu control_probe.py
