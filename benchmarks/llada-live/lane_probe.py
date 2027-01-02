"""Read-only Live control study using the official duplex API. No desktop."""
from pathlib import Path
import time
import hashlib
import json

# A natural-language delegation can be abbreviated. Ask the model to keep
# the entire request when the receiver cannot hear the audio.
RELAY = '后台正在执行任务，听不到用户的声音。请将刚才插话的完整要求原样委派给后台，包括否定、等待条件和对语音的要求。不要代替用户决定。'
NOTES = '你正在使用电脑上的语音便笺。用户说话后，请直接委派助手记录用户刚才说的原话，简短回应也要记录。只发一条委派，不添加解释、不改写。'

def trial(model, tok, prompt, hint, blocks, endpoint):
    start = time.monotonic()
    results = []
    with model.new_duplex_session(tok, system_prompt=prompt, mode='ar', sampling='greedy') as lane:
        for i, block in enumerate(blocks):
            event = lane.step(block, prefix=hint if i == endpoint else '')
            results.append(event['state'])
            calls = event['delegations']
            errors = event.get('protocol_errors', [])
            if errors or calls:
                break
    status = ('invalid' if errors or len(calls)>1 else 'missing' if not calls else
              'early' if i < endpoint else 'unbound' if results[-1] not in ('response','backchannel') else 'closed')
    return dict(status=status, ticks=len(results), delta=i-endpoint,
                ms=round((time.monotonic()-start)*1000), errors=len(errors),
                handoffs=len(calls), goal=calls[0]['content'] if status=='closed' else '')

def main():
    import numpy as np
    import torch
    import soundfile as sf
    from hf_duplex import load_model, load_tokenizer
    from split_web import GUI_HASH, QUERY
    root = Path('/weights/thinker')
    gui = json.loads((root/'config.json').read_text())['duplex']['additional_system_prompts']['gui']
    assert hashlib.sha256(gui.encode()).hexdigest() == GUI_HASH
    cases = json.loads(Path('/lab/probe/lane.json').read_text())
    shapes = {}
    for folder in ['/lab/voices','/lab/probe/stimuli']:
        for path in Path(folder).rglob('*.wav'):
            b, rate = sf.read(str(path), dtype='int16')
            if rate==16000 and b.ndim==1:
                shapes[hashlib.sha256(b.tobytes()).hexdigest()]=b
    sweep = Path('/lab/probe/phase-sweep').is_file()
    if len(cases)!=(120 if sweep else 30) or any(c['sha'] not in shapes for c in cases):
        raise ValueError('Missing PCM')
    tok = load_tokenizer(root)
    model = load_model(root)
    model.prepare_duplex_audio()
    options = [('query',gui,QUERY),('plain',gui,''),('relay',gui,RELAY),('notes',gui+'\n\n'+NOTES,RELAY)]
    resume = Path('/lab/probe/next-index')
    skip = int(resume.read_text()) if resume.exists() else 0
    position = 0
    silent = set()
    if sweep:
        options = options[:2]
    for case in cases:
        data = shapes[case['sha']].astype('float32')/32768
        data = np.pad(data, (16*case['phase'], 15*6400))[6400*case['floor']:]
        data[:case['offset']]=0
        end = case['quiet']
        assert end>=0 and len(data)>=(end+9)*6400
        for profile,prompt,hint in options:
            for muted in (False, True):
                # With all-zero PCM and no prior context, only the endpoint and profile vary.
                if sweep and muted:
                    if (profile,end) in silent:
                        continue
                    silent.add((profile,end))
                position += 1
                if position <= skip:
                    continue
                # Forced synthetic endpoint for muted controls only. The actual VAD would not open.
                audio = data[:6400*(end+9)].reshape(-1,6400)
                torch.cuda.reset_peak_memory_stats()
                try:
                    result = trial(model,tok,prompt,hint,np.zeros_like(audio) if muted else audio,end)
                except RuntimeError as exc:
                    if 'Missing duplex im_end' not in str(exc):
                        raise
                    result = dict(status='missing_end', goal='')
                print('LANE '+json.dumps(dict(key=case['key'],profile=profile,muted=muted,
                    peak_mib=round(torch.cuda.max_memory_allocated()/2**20),**result),
                    ensure_ascii=False),flush=True)
    print('Probe-done',flush=True)

if __name__=='__main__':
    main()
