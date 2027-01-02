#!/usr/bin/env bash
# Run only in a private offline container with a dedicated Python environment.
set -euo pipefail
umask 077
cd /lab/hfenv
export HF_HUB_OFFLINE=1 HF_DATASETS_OFFLINE=1 HF_HOME=/lab/hfenv/cache
export PYTHONNOUSERSITE=1 PIP_DISABLE_PIP_VERSION_CHECK=1
export OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=4 MKL_NUM_THREADS=2
export PATH=/lab/hfenv/py/bin:/usr/local/cuda/bin:$PATH
export CUDA_HOME=/usr/local/cuda
site=/lab/hfenv/py/lib/python3.12/site-packages
export LD_LIBRARY_PATH="$site/nvidia/cu13/lib:$site/nvidia/cudnn/lib:$site/nvidia/nccl/lib:$site/nvidia/cusparselt/lib:$site/nvidia/nvshmem/lib:${LD_LIBRARY_PATH:-}"
case "$1" in
  install)
    [[ ! -d py ]]
    python3 -m venv py
    py/bin/python -m pip install --no-index --no-deps --no-cache-dir wheels/*.whl
    py/bin/python -m pip check
    py/bin/python -m pip freeze > installed.lock
    ;;
  serve|web|probe)
    cd /lab/livehf
    # The FlagScale image includes two plugins newer than the pinned cuDNN.
    # Quarantine them only in the disposable container's own overlay.
    [[ "${FD_LIVE_DISPOSABLE:-}" == 1 && "$(stat -f -c %T /usr/lib/x86_64-linux-gnu)" == overlayfs ]]
    private=$(mktemp -d)
    for f in /usr/lib/x86_64-linux-gnu/libcudnn_{engines_tensor_ir,ext}.so.9.25.0; do
      if [[ -f "$f" && ! -e "$site/nvidia/cudnn/lib/$(basename "$f" .25.0)" ]]; then
        mv "$f" "$private/"
      fi
    done
    /lab/hfenv/py/bin/python -c 'import torch; assert torch.cuda.device_count() == 1; print(torch.cuda.get_device_name(0))'
    if [[ "$1" == probe ]]; then
      export PYTHONPATH=/lab/livehf/hf
      exec /lab/hfenv/py/bin/python -Bu /lab/probe/lane_probe.py
    fi
    if [[ "$1" == web ]]; then
      export PYTHONPATH=/lab/hfenv/tts
      if [[ "${LAB_SPLIT:-}" == yes ]]; then
        exec /lab/hfenv/py/bin/python -Bu hf/split_web.py
      fi
      exec /lab/hfenv/py/bin/python -Bu hf/serve_web.py --model-root /weights
    fi
    exec /lab/hfenv/py/bin/python -Bu hf/hf_duplex.py --model /weights/thinker --port 18777 --prompt-preset gui
    ;;
  *) exit 2 ;;
esac
