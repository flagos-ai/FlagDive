"""Diagnostic only. Score control letters in Live, without a Web or Pi connection."""
import hashlib
import json
import os
from pathlib import Path
import time

CLASSES = dict(zip('ABCDEFG', ['ack', 'mute', 'pause', 'cancel', 'revise', 'resume', 'hold']))
PROMPT = """你正在通过语音协助用户操作电脑。用户插话后，判断真实意图。
A 仅表示认同或在听；B 要求不再播报但继续工作；C 暂时停下工作；D 放弃当前任务；
E 修改要求；F 恢复先前暂停的工作；G 无语音、其他或不确定。
听完后，直接输出 <delegation>一个英文字母</delegation>，不要解释。"""
QUERY = "插话结束。按用户刚才的语音选择一个字母，没有听到或不确定选G。"


def files(root):
    for n in range(1, 6):
        for task, label, index in [('backchannel', 'ack', 2), ('interrupt', 'mute', 2),
                                   ('cancel', 'cancel', 2), ('pause', 'pause', 2),
                                   ('revise', 'revise', 2), ('pause', 'resume', 3)]:
            if task in ('backchannel', 'interrupt'):
                path = Path('/lab/voices') / f'{task}{n}-{index}.wav'
            else:
                path = root / f'{task}-0{n}' / f'0{index}.wav'
            yield n, label, path


def probe(model, tokenizer, blocks, timing):
    # Use either a final silent query tick or the last recorded block.
    # Teacher-force only the response state and open delegation marker.
    # No class, continuation, end tag or edit is supplied to this model.
    import torch
    from hf_duplex import SAMPLES
    import numpy as np
    with torch.inference_mode(), model.new_duplex_session(
            tokenizer, system_prompt=PROMPT, mode='ar', sampling='greedy') as call:
        states = []
        prior = 0
        ticks = len(blocks)
        if timing == 'last':
            query = blocks[-1]
            blocks = blocks[:-1]
        elif timing == 'tail':
            query = np.zeros(SAMPLES, dtype=np.float32)
        else:
            raise ValueError('Unknown query timing')
        for block in blocks:
            event = call.step(block)
            states.append(event['state'])
            prior += len(event['delegations'])
        torch.cuda.synchronize()
        start = time.monotonic()
        p = call.protocol
        ids, offset = p.chunk_ids(first=not blocks, prefix=QUERY)
        ids.extend([p.ids['response'], p.tags.opening])
        vectors = call._encode(query)
        embeds = model.get_input_embeddings()(call._tensor(ids))
        embeds[:, offset:offset+5] = vectors
        out = model(inputs_embeds=embeds, past_key_values=call.cache, logits_to_keep=1)
        logits = out.logits[0, -1].float()
        encoded = [tokenizer.encode(c, add_special_tokens=False) for c in CLASSES]
        if any(len(x) != 1 for x in encoded) or len({x[0] for x in encoded}) != len(CLASSES):
            raise ValueError('Non-atomic control labels')
        codes = [x[0] for x in encoded]
        subset = logits[codes]
        if not torch.isfinite(subset).all():
            raise ValueError('Invalid logits')
        pred = list(CLASSES.values())[int(subset.argmax())]
        mass = logits.softmax(-1)[codes].sum().item()
        conf = subset.softmax(-1).max().item()
        top = int(logits.argmax()) in codes
        return dict(pred=pred, mass=round(mass, 7), confidence=round(conf, 6),
                    unconstrained_top=top, prior=prior, ticks=ticks,
                    readout_ms=round(1000*(time.monotonic()-start), 2))


def main():
    from hf_duplex import load_model, load_tokenizer, audio_chunks
    import torch
    import numpy as np
    timing = os.environ.get('LAB_QUERY_TICK', 'tail')
    paths = list(files(Path('/lab/desk/control/inputs')))
    if not all(p.is_file() for _, _, p in paths):
        raise RuntimeError('Missing input')
    directory = Path('/weights/thinker')
    tokenizer = load_tokenizer(directory)
    model = load_model(directory)
    model.prepare_duplex_audio()
    for n, expected, path in paths:
        frames = list(audio_chunks(path, tail=0))
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        for muted in [False, True]:
            blocks = [np.zeros_like(x) for x in frames] if muted else frames
            torch.cuda.reset_peak_memory_stats()
            result = probe(model, tokenizer, blocks, timing)
            print(json.dumps(dict(timing=timing, index=n, source=expected, muted=muted, sha=digest,
                                  target="hold" if muted else expected,
                                  peak_mib=round(torch.cuda.max_memory_allocated()/2**20),
                                  **result)), flush=True)


if __name__ == '__main__':
    main()
