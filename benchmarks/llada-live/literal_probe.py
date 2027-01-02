"""Audio-only first-turn study. No access to the planner, judge, or desktop."""
import hashlib
import json
from pathlib import Path

from lane_probe import trial
from literal_prompt import initial, PROFILES


def main():
    import numpy as np
    import soundfile as sf
    import torch
    from hf_duplex import load_model, load_tokenizer
    root = Path('/weights/thinker')
    gui = json.loads((root/'config.json').read_text())['duplex']['additional_system_prompts']['gui']
    prompts = {p: initial(gui, p) for p in PROFILES}
    cases = json.loads(Path('/lab/probe/lane.json').read_text())
    source = {}
    for folder in ['/lab/voices', '/lab/probe/stimuli']:
        for path in Path(folder).rglob('*.wav'):
            b, rate = sf.read(str(path), dtype='int16')
            if rate == 16000 and b.ndim == 1:
                source[hashlib.sha256(b.tobytes()).hexdigest()] = b
    if len(cases) not in (5, 30) or any(c['sha'] not in source or c['key'] != i for i, c in enumerate(cases)):
        raise ValueError('Missing PCM')
    tok = load_tokenizer(root)
    model = load_model(root)
    model.prepare_duplex_audio()
    for key in range(-1, len(cases)):
        if key < 0:
            pcm = np.zeros(160000, dtype=np.float32)
            endpoint = 25
        else:
            pcm = source[cases[key]['sha']].astype('float32')/32768
            endpoint = cases[key]['quiet']
        blocks = np.pad(pcm, (0, 12*6400))[:(endpoint+9)*6400].reshape(-1, 6400)
        for i in range(len(PROFILES)):
            profile = PROFILES[(key+i+1)%len(PROFILES)]
            torch.cuda.reset_peak_memory_stats()
            try:
                outcome = trial(model, tok, prompts[profile], '', blocks, endpoint)
            except RuntimeError as exc:
                if 'Missing duplex im_end' not in str(exc):
                    raise
                outcome = dict(status='missing_end', goal='')
            print('OPEN '+json.dumps(dict(key=key, profile=profile,
                  peak_mib=round(torch.cuda.max_memory_allocated()/2**20), **outcome),
                  ensure_ascii=False), flush=True)
    print('Probe-done', flush=True)


if __name__ == '__main__':
    main()
