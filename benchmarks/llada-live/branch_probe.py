"""Check a frozen pre-hint branch against an independent full no-hint read."""
import hashlib
import json
from pathlib import Path
import time
from speech_branch import check_source, checkpoint
from split_web import QUERY, GUI_HASH, project
from speech_retry import read
from brief_control import endpoint


def test(model, tok, prompt, blocks):
    def session():
        return model.new_duplex_session(tok,system_prompt=prompt,mode='ar',sampling='greedy')

    def run(lane, samples):
        started=time.monotonic()
        event,status=read(lane,samples,project)
        return status,event,round((time.monotonic()-started)*1000,2)

    with session() as parent:
        for block in blocks[:-1]:
            step=parent.step(block)
            if step['delegations'] or step.get('protocol_errors'):
                return dict(outcome='early')
        child,ms=checkpoint(parent)
        with child:
            last=blocks[-1]
            primary=endpoint(parent,last,project(parent.step(last,prefix=QUERY)),project)
            a,x,fast=run(child,[last])
    with session() as fresh:
        b,y,full=run(fresh,list(blocks))
    return dict(outcome='same' if a==b and x==y else 'different', fork=a, full=b,
                reason=','.join(primary['protocol_errors']), prep_ms=ms, fork_ms=fast,full_ms=full)


def main():
    import numpy as np
    import soundfile as sf
    import torch
    from hf_duplex import load_model, load_tokenizer
    check_source()
    root=Path('/weights/thinker')
    gui=json.loads((root/'config.json').read_text())['duplex']['additional_system_prompts']['gui']
    assert hashlib.sha256(gui.encode()).hexdigest()==GUI_HASH
    sources={}
    for folder in ['/lab/voices','/lab/probe/stimuli']:
        for path in Path(folder).rglob('*.wav'):
            data,rate=sf.read(str(path),dtype='int16')
            if rate==16000 and data.ndim==1:
                sources[hashlib.sha256(data.tobytes()).hexdigest()]=data
    cases=json.loads(Path('/lab/probe/lane.json').read_text())
    tok=load_tokenizer(root)
    model=load_model(root)
    model.prepare_duplex_audio()
    for key,c in enumerate(cases):
        end=c['quiet']
        samples=sources[c['sha']][c['start']:].astype('float32')/32768
        blocks=np.pad(samples,(0,6400*4))[:6400*(end+1)].reshape(-1,6400)
        torch.cuda.reset_peak_memory_stats()
        result=test(model,tok,gui,blocks)
        print('BRANCH '+json.dumps(dict(key=key,blocks=len(blocks),
              peak_mib=round(torch.cuda.max_memory_allocated()/2**20),**result)),flush=True)
    print('Probe-done',flush=True)


if __name__=='__main__':
    main()
