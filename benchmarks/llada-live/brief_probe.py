"""Read-only, voice-only control sweeps. No actor or route is available."""
import hashlib
import json
from pathlib import Path
import time

from brief_control import profile, endpoint
from split_web import GUI_HASH, QUERY, project


def trial(model, tok, gui, mode, blocks, quiet):
    prompt, hint = profile(gui, QUERY, mode)
    started = time.monotonic()
    with model.new_duplex_session(tok, system_prompt=prompt, mode='ar', sampling='greedy') as lane:
        for seq, block in enumerate(blocks):
            event = project(lane.step(block, prefix=hint if seq == quiet else ''))
            if seq == quiet:
                event = endpoint(lane, block, event, project)
            if event['protocol_errors'] or event['delegations']:
                break
    calls, errors = event['delegations'], event['protocol_errors']
    status = ('exhausted' if errors == ['Unsettled endpoint'] else 'invalid' if errors or len(calls)>1 else
              'missing' if not calls else 'early' if seq < quiet else
              'unbound' if event['state'] not in ('response','backchannel') else 'closed')
    return dict(status=status, tail=event.get('tail',0), delta=seq-quiet, errors=errors,
                ms=round((time.monotonic()-started)*1000), goal=calls[0] if status=='closed' else '')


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
    tok = load_tokenizer(root)
    model = load_model(root)
    model.prepare_duplex_audio()
    seen = set()
    modes = (('cue','clean','agent','prompt') if Path('/lab/probe/second').is_file()
             else ('query','brief','handoff','both'))
    for slot in json.loads(Path('/lab/probe/lane.json').read_text()):
        if slot['offset']:
            continue
        samples = sources[slot['sha']].astype('float32')/32768
        end = slot['quiet']
        start = 6400*slot['floor']-16*slot['phase']
        assert start >= 0 and end >= 0
        blocks = np.pad(samples[start:],(0,6400*10))[:6400*(end+9)].reshape(-1,6400)
        for muted in (False, True):
            key = (None if muted else slot['sha'], start if not muted else 0, end)
            if key in seen:
                continue
            seen.add(key)
            for mode in modes:
                torch.cuda.reset_peak_memory_stats()
                try:
                    result = trial(model,tok,gui,mode,np.zeros_like(blocks) if muted else blocks,end)
                except RuntimeError as exc:
                    if 'Missing duplex im_end' not in str(exc):
                        raise
                    result = dict(status='missing_end',goal='')
                print('BRIEF '+json.dumps(dict(key=slot['key'],mode=mode,muted=muted,
                    peak_mib=round(torch.cuda.max_memory_allocated()/2**20),**result),
                    ensure_ascii=False),flush=True)
    print('Probe-done',flush=True)


if __name__ == '__main__':
    main()
