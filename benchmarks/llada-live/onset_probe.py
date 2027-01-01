"""Offline timing of GUI feedback relative to the utterance. No control tools."""
from pathlib import Path
import hashlib
import json
import time
from brief_control import endpoint
from split_web import GUI_HASH, QUERY, project

# Do not describe a fictitious desktop state in a voice instruction.
RELAY = '请把接下来听到的插话原样委派给后台，保留简短应答和否定，不要转述本提示。听不清就不委派。'
CLEAN = QUERY[QUERY.index('请根据'):]
MODES = ('baseline', 'warm', 'before', 'relay', 'onset', 'split')


SETTLE = ('tail', 'warm-tail', 'clean', 'notice', 'report', 'opening')


PLAYBACK = ('current', 'both', 'roles', 'faithful', 'separate', 'whole')


def feedback(mode, seq, last):
    if mode in PLAYBACK:
        from playback_hint import message
        return message(mode, QUERY) if seq==last else ''
    if mode in SETTLE:
        if seq != last:
            return ''
        if mode == 'clean':
            return CLEAN
        if mode == 'notice':
            return '本轮语音输入已结束。' + CLEAN
        if mode == 'report':
            return '请把刚才听到的插话原样委派给后台，保留简短应答和否定。未听清时不要委派。'
        if mode == 'opening':
            return '语音输入结束，请保留用户原话。' + CLEAN
        return QUERY
    if mode not in MODES:
        raise ValueError('Unknown control timing')
    if seq == -1:
        return {'before': CLEAN, 'relay': RELAY, 'split': RELAY}.get(mode, '')
    if mode == 'onset' and seq == 0:
        return CLEAN
    if seq == last:
        return {'baseline': QUERY, 'warm': QUERY, 'split': CLEAN}.get(mode, '')
    return ''


def read(lane, blocks, mode):
    last = len(blocks)-1
    if last < 1:
        raise ValueError('Missing endpoint')
    start = time.monotonic()
    warm = mode in ('warm','before','relay','split','warm-tail')
    for seq in range(-int(warm), last+1):
        buf = blocks[seq] if seq>=0 else blocks[0]*0
        try:
            e = project(lane.step(buf, prefix=feedback(mode, seq, last)))
            if seq == last:
                if mode in SETTLE or mode in PLAYBACK:
                    # Diagnostic only. Include up to two additional silent
                    # inputs even if Live is still listening at the endpoint.
                    for n in (1,2):
                        if e['delegations'] or e['protocol_errors']:
                            break
                        e = project(lane.step(buf*0))
                        e['tail'] = n
                else:
                    e = endpoint(lane, buf, e, project)
        except RuntimeError as exc:
            if 'Missing duplex im_end' not in str(exc):
                raise
            return dict(status='missing_end', seq=seq)
        if e['protocol_errors'] or e['delegations']:
            break
    calls,errors = e['delegations'],e['protocol_errors']
    status = ('limit' if errors==['Unsettled endpoint'] else
              'invalid' if errors or len(calls)>1 else 'missing' if not calls else
              'early' if seq<last else 'unbound' if e['state'] not in ('response','backchannel') else 'closed')
    return dict(status=status, seq=seq, tail=e.get('tail',0), ms=round((time.monotonic()-start)*1000),
                label=calls[0] if status=='closed' else '')


CALENDAR = ('tail-1','tail-2','opening-1','opening-2','repeat-1','repeat-2')


def run(model,tok,gui,frames,mode):
    if mode in PLAYBACK:
        with model.new_duplex_session(tok,system_prompt=gui,mode='ar',sampling='greedy') as lane:
            stamp = hashlib.sha256(lane.prompt['text'].encode()).hexdigest()
            return dict(prompt_sha=stamp,**read(lane,frames,mode))
    if mode in CALENDAR:
        from calendar_probe import session
        hint = 'opening' if mode.startswith('opening') else 'tail'
        with session(model,tok,gui,mode) as (lane,digest):
            return dict(prompt_sha=digest,**read(lane,frames,hint))
    with model.new_duplex_session(tok,system_prompt=gui,mode='ar',sampling='greedy') as lane:
        return read(lane,frames,mode)


def main():
    import numpy as np
    import soundfile as sf
    import torch
    from hf_duplex import load_model, load_tokenizer
    root = Path('/weights/thinker')
    gui = json.loads((root/'config.json').read_text())['duplex']['additional_system_prompts']['gui']
    if hashlib.sha256(gui.encode()).hexdigest()!=GUI_HASH:
        raise ValueError('Unpinned preset')
    clips = {}
    for folder in ('/lab/voices','/lab/probe/stimuli'):
        for p in Path(folder).rglob('*.wav'):
            x,hz = sf.read(str(p),dtype='int16')
            if hz==16000 and x.ndim==1:
                clips[hashlib.sha256(x.tobytes()).hexdigest()] = x
    slots = json.loads(Path('/lab/probe/lane.json').read_text())
    tok = load_tokenizer(root)
    model = load_model(root)
    model.prepare_duplex_audio()
    modes = SETTLE if Path('/lab/probe/settle').is_file() else MODES
    if Path('/lab/probe/calendar').is_file():
        modes = CALENDAR
    if Path('/lab/probe/playback').is_file():
        modes = PLAYBACK
    seen = set()
    for i,s in enumerate(slots):
        end = s['quiet']
        if s['start']<0 or end<1:
            raise ValueError('Invalid control window')
        wave = clips[s['sha']][s['start']:].astype('float32')/32768
        frames = np.pad(wave,(0,6400*4))[:6400*(end+1)].reshape(end+1,6400)
        for silent in (False,True):
            if silent and end in seen:
                continue
            if silent:
                seen.add(end)
            for j in range(len(modes)):
                mode = modes[(i+j)%len(modes)]
                torch.cuda.reset_peak_memory_stats()
                result=run(model,tok,gui,np.zeros_like(frames) if silent else frames,mode)
                print('ONSET '+json.dumps(dict(key=i,silent=silent,mode=mode,
                      peak_mib=round(torch.cuda.max_memory_allocated()/2**20),**result),
                      ensure_ascii=False),flush=True)
    print('Probe-done',flush=True)


if __name__=='__main__':
    main()
