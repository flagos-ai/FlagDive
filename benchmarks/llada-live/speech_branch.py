"""Transient pre-hint state for the pinned greedy Live CUDA worker only."""
from copy import copy, deepcopy
from hashlib import sha256
from pathlib import Path
import time

PINS = {
    'duplex_llada_live.py': 'e59ff54f47eadaa85d4e3b7eef64020f071b615dbef30e18d987a0bb335fbf31',
    'duplex_protocol.py': '7ef7dd1dca3715f788e55385428b76adbbd3d3833e1452ffcfad3e2c8be08ff3',
    'modeling_llada_live_cuda.py': '904b1a31f5ee4c66510ce25d57cdcc9c624e65d27c680dc6f039402ede24f2c5',
}


def check_source():
    from llada_live_thinker import duplex_llada_live
    src = Path(duplex_llada_live.__file__).parent
    for name, digest in PINS.items():
        if sha256((src/name).read_bytes()).hexdigest()!=digest:
            raise RuntimeError('Unverified Live source for endpoint branch')


def fork_live(lane):
    """One local branch. Share read-only weights, never writable decode state."""
    if lane.mode!='ar' or lane.sampling!='greedy' or lane.generation_options:
        raise ValueError('Only greedy AR can branch')
    src = lane.cache
    if type(src).__name__!='LLaDA3LiveCudaCache' or not 0 < src.length < src.capacity:
        raise ValueError('Unsupported Live cache')
    # Upstream commits only the prefix of MLA KV. KDA and convolution
    # histories are updated in place even on a single-token forward.
    child = copy(lane)
    child.cache = lane.model.new_cache(src.capacity)
    child.cache.kv[:, :src.length].copy_(src.kv[:, :src.length])
    for name in ('state','conv','slots'):
        getattr(child.cache,name).copy_(getattr(src,name))
    child.cache.advance(src.length)
    child.protocol = copy(lane.protocol)
    child.protocol.tags = deepcopy(lane.protocol.tags)
    child.audio = copy(lane.audio)
    # History elements are immutable CNN outputs, not the CUDA graph buffers.
    child.audio.history = lane.audio.history.copy()
    child.generation_options = {}
    return child


def checkpoint(lane):
    import torch
    start = time.monotonic()
    with torch.inference_mode():
        other = fork_live(lane)
        torch.cuda.current_stream(lane.model.device).synchronize()
    return other, round((time.monotonic()-start)*1000, 3)
