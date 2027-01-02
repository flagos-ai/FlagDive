#!/usr/bin/env bash
# Run inside a private FlagScale container, lab at /lab, read-only checkpoint at /weights.
set -euo pipefail
umask 077
cd /lab
export PYTHONNOUSERSITE=1 HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_DATASETS_OFFLINE=1
export OMP_NUM_THREADS=4 OPENBLAS_NUM_THREADS=2 MKL_NUM_THREADS=2
export HF_HOME=/lab/cache/hf XDG_CACHE_HOME=/lab/cache SGLANG_CACHE_DIR=/lab/cache/sgl
export TORCH_EXTENSIONS_DIR=/lab/cache/torch TRITON_CACHE_DIR=/lab/cache/triton
export FLASHINFER_WORKSPACE_BASE=/lab/cache/flash SGLANG_OMNI_STARTUP_TIMEOUT=900
site=/lab/py/lib/python3.12/site-packages
export PATH=/lab/py/bin:/usr/local/cuda/bin:$PATH
export CUDA_HOME=/usr/local/cuda
export CPLUS_INCLUDE_PATH="$site/nvidia/nccl/include:$CUDA_HOME/include:${CPLUS_INCLUDE_PATH:-}"
export LD_LIBRARY_PATH="$site/nvidia/cu13/lib:$site/nvidia/cudnn/lib:$site/nvidia/nccl/lib:$site/nvidia/cusparselt/lib:$site/nvidia/nvshmem/lib:${LD_LIBRARY_PATH:-}"
export PYTHONPATH="/lab/omni:$site/nvidia_cutlass_dsl/dsl_packages:$site"
case "$1" in
  install)
    python3 -m pip install --disable-pip-version-check --no-index --no-deps --no-cache-dir /lab/wheels/*.whl
    echo '37a91a3921809d9f44748ffc73c0a55c9f366c85a3ef5c2ae0cc09540432eb96  openai_whisper-20250625.tar.gz' | sha256sum -c -
    [[ ! -e "$site/whisper" ]]
    tar -xzf openai_whisper-20250625.tar.gz -C "$site" --strip-components=1 openai_whisper-20250625/whisper
    python3 -m pip freeze --disable-pip-version-check > installed.lock
    ;;
  check)
    export PYTHONPATH="$PYTHONPATH:/lab/omni/tests/unit_test/minicpm_o"
    python3 -m pytest -q test_receipts.py omni/tests/unit_test/minicpm_o/{test_fc_duplex,test_delegate_calls,test_realtime_session_params}.py
    ;;
  serve)
    python3 -u - <<'PY'
import torch, transformers, sglang
print(torch.__version__, transformers.__version__, sglang.__version__)
assert torch.cuda.device_count() == 2
for i in range(2):
    print(torch.cuda.get_device_name(i), torch.ones(4, device=f'cuda:{i}').sum().item())
PY
    exec python3 -u -m sglang_omni.cli serve --config /lab/fc.yaml --host 127.0.0.1 \
      --port 51386 --model-name MiniCPM-o-5_5 --enable-realtime
    ;;
  *) exit 2 ;;
esac
