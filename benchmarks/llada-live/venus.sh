#!/usr/bin/env bash
# Private offline vLLM environment. No client or desktop runs on import.
set -euo pipefail
umask 077
cd /lab/v36
export HF_HUB_OFFLINE=1 HF_DATASETS_OFFLINE=1 HF_HOME=$PWD/cache/hf
export VLLM_NO_USAGE_STATS=1 DO_NOT_TRACK=1 VLLM_HOST_IP=127.0.0.1
export NCCL_SOCKET_IFNAME=lo GLOO_SOCKET_IFNAME=lo XDG_CACHE_HOME=$PWD/cache
export PYTHONNOUSERSITE=1 PIP_DISABLE_PIP_VERSION_CHECK=1
export OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=4 MKL_NUM_THREADS=2
export PATH="$PWD/py/bin:/usr/local/cuda/bin:$PATH" CUDA_HOME=/usr/local/cuda
site=$PWD/py/lib/python3.12/site-packages
export LD_LIBRARY_PATH="$site/nvidia/cu13/lib:$site/nvidia/cudnn/lib:$site/nvidia/nccl/lib:$site/nvidia/cusparselt/lib:$site/nvidia/nvshmem/lib:${LD_LIBRARY_PATH:-}"
case "$1" in
  install)
    [[ ! -d py ]]
    python3 -m venv py
    py/bin/python -m pip install --no-index --no-deps --no-cache-dir wheels/*.whl
    py/bin/python -m pip check
    py/bin/python -m pip freeze > installed.lock
    grep -q 'Qwen4MoeForConditionalGeneration' "$site/vllm/model_executor/models/registry.py"
    grep -q '"qwen4"' "$site/vllm/tool_parsers/__init__.py"
    grep -q '"qwen4"' "$site/vllm/reasoning/__init__.py"
    echo "Found Qwen4 MoE and both parsers"
    ;;
  serve)
    # Keep warmup local. FlashInfer's default GDN backend may try fetching
    # extra NVIDIA kernels even with the HF offline flags set.
    export FLASHINFER_NO_DOWNLOAD=1 VLLM_ALLREDUCE_USE_FLASHINFER=0
    export VLLM_USE_FLASHINFER_SAMPLER=0
    py/bin/python -c 'import torch; assert torch.cuda.device_count() == 2'
    bind=(--host 127.0.0.1 --port 8000)
    if [[ "${LAB_JOIN:-}" = yes ]]; then
      [[ -d /link && ! -e /link/venus.sock ]]
      bind=(--uds /link/venus.sock)
    fi
    # The IPC image processor cache is independent of KV prefix caching.
    case "${FD_VENUS_MM:-default}" in
      default) ;;
      off) bind+=(--mm-processor-cache-gb 0) ;;
      *) echo "Invalid Venus multimodal cache profile" >&2; exit 2 ;;
    esac
    speed=(--enforce-eager)
    if [[ "${FD_GRAPH:-}" == decode ]]; then
      speed=(--compilation-config '{"mode":0,"cudagraph_mode":"FULL_DECODE_ONLY","cudagraph_capture_sizes":[1,2,4]}')
    fi
    exec py/bin/vllm serve /weights --served-model-name inclusionAI/Agent-Venus-35BA3B \
      "${bind[@]}" --trust-remote-code --tensor-parallel-size 2 \
      --max-model-len 32768 --enable-prefix-caching --enable-auto-tool-choice \
      "${speed[@]}" --moe-backend triton --gdn-prefill-backend triton \
      --attention-backend FLASH_ATTN --max-num-seqs 4 \
      --tool-call-parser qwen4 --reasoning-parser qwen4
    ;;
  *) exit 2 ;;
esac
