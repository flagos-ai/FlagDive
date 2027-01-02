"""Compare native Live control boundaries, without desktop access or a router."""
import hashlib
import json
from pathlib import Path
import time
from split_web import QUERY, GUI_HASH


def policies(gui):
    relay = gui.replace('只委派本轮需要执行的操作，不重复执行之前的步骤。',
                        '把本轮听到的原话委派给后台，包括简短应答，不重复之前的步骤。')
    relay = relay.replace('简明、可执行的自然语言指令', '用户的原话，不补充状态、对象或操作')
    return [('query', gui, QUERY, 0), ('plain', gui, '', 0),
            ('delayed', gui, QUERY, 1), ('quote', relay, '', 0),
            ('context', relay, '后台正在等待语音输入。', 0)]


def measure(model, tok, profile, blocks, end):
    mode, prompt, hint, delay = profile
    begin = time.monotonic()
    trace = []
    with model.new_duplex_session(tok, system_prompt=prompt, mode='ar', sampling='greedy') as session:
        for seq, block in enumerate(blocks):
            try:
                result = session.step(block, prefix=hint if seq == end+delay else '')
            except RuntimeError as exc:
                if 'Missing duplex im_end' not in str(exc):
                    raise
                return dict(status='missing_end', trace=trace)
            calls = result['delegations']
            errors = result.get('protocol_errors', [])
            trace.append([result['state'], bool(result['delegation_started']), bool(result['turn_eos'])])
            if calls or errors:
                break
    status = ('invalid' if errors or len(calls)>1 else 'missing' if not calls else
              'early' if seq < end else 'unbound' if result['state'] not in ('response','backchannel') else 'closed')
    return dict(status=status, trace=trace, delta=seq-end, errors=errors,
                ms=round((time.monotonic()-begin)*1000), goal=calls[0]['content'] if status=='closed' else '')


def main():
    import numpy as np
    import soundfile as sf
    import torch
    from hf_duplex import load_model, load_tokenizer
    root = Path('/weights/thinker')
    gui = json.loads((root/'config.json').read_text())['duplex']['additional_system_prompts']['gui']
    assert hashlib.sha256(gui.encode()).hexdigest() == GUI_HASH
    sources = {}
    for folder in ['/lab/voices','/lab/probe/stimuli']:
        for path in Path(folder).rglob('*.wav'):
            data, rate = sf.read(str(path),dtype='int16')
            if rate==16000 and data.ndim==1:
                sources[hashlib.sha256(data.tobytes()).hexdigest()] = data
    slots = json.loads(Path('/lab/probe/lane.json').read_text())
    if not all(x['sha'] in sources and x['start']>=0 for x in slots):
        raise ValueError('Missing source or invalid onset')
    tok = load_tokenizer(root)
    model = load_model(root)
    model.prepare_duplex_audio()
    silent = set()
    for key,slot in enumerate(slots):
        end = slot['quiet']
        samples = sources[slot['sha']][slot['start']:].astype('float32')/32768
        blocks = np.pad(samples,(0,6400*6))[:6400*(end+5)].reshape(-1,6400)
        for muted in (False,True):
            if muted:
                if end in silent:
                    continue
                silent.add(end)
            for policy in policies(gui):
                torch.cuda.reset_peak_memory_stats()
                result=measure(model,tok,policy,np.zeros_like(blocks) if muted else blocks,end)
                print('CTRL '+json.dumps(dict(key=key,mode=policy[0],muted=muted,
                      peak_mib=round(torch.cuda.max_memory_allocated()/2**20),**result),
                      ensure_ascii=False),flush=True)
    print('Probe-done',flush=True)


if __name__=='__main__':
    main()
