"""Stage public experiment files with pinned hashes. Never execute remote code."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import subprocess
import time
from urllib.parse import quote

REVISIONS = {
    'Realtime-Venus-Omni-1.5': 'e3ec33e5339a067bf4978b819f0452c3e25eb4d8',
    'LLaDA3.0-Live': 'b084919936022d849b9405ed1f2bdbe54efb313f',
    'Agent-Venus-35BA3B': 'f9604f120965577fa23fd3197cc1bd4ceaa011bd',
}


def valid(path, size, digest):
    if not path.is_file() or path.stat().st_size != size:
        return False
    h = hashlib.sha256() if len(digest) == 64 else hashlib.sha1(f'blob {size}\0'.encode())
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(4 << 20), b''):
            h.update(block)
    return h.hexdigest() == digest


def fetch(item):
    key, (size, digest, ms, hf) = item
    owner, model, sub = key.split('/', 2)
    if owner != 'inclusionAI' or REVISIONS.get(model) != hf or Path(sub).is_absolute() or '..' in Path(sub).parts:
        raise ValueError('Unexpected repository or revision')
    dest = Path('weights') / model / sub
    dest.parent.mkdir(exist_ok=True, parents=True)
    part = dest.with_name(dest.name + '.part')
    if dest.exists():
        if not valid(dest, size, digest):
            raise ValueError(f'Preserve conflicting artifact {dest}')
        return True
    for attempt in range(7):
        repo = 'https://www.modelscope.cn/models' if attempt < 5 else 'https://huggingface.co'
        revision = ms if attempt < 5 else hf
        url = f'{repo}/{owner}/{model}/resolve/{revision}/{quote(sub)}'
        if not part.exists() or part.stat().st_size < size:
            subprocess.run(['curl', '--proto', '=https', '-fsSL', '--connect-timeout', '20',
                            '--speed-limit', '16384', '--speed-time', '90', '--max-time', '3600',
                            '-C', '-', '--max-filesize', str(size), '-o', str(part), url])
        if valid(part, size, digest):
            part.replace(dest)
            print('verified', key, size, repo, flush=True)
            return True
        if part.exists() and part.stat().st_size >= size:
            part.unlink()
            print('mismatch', key, flush=True)
        time.sleep(min(8, 2 ** attempt))
    print('incomplete', key, flush=True)
    return False


if __name__ == '__main__':
    jobs = json.loads(Path('checkpoints.json').read_text())
    work = sorted(jobs.items(), key=lambda pair: ('LLaDA3.0-Live' not in pair[0], -pair[1][0]))
    with ThreadPoolExecutor(max_workers=6) as pool:
        result = list(pool.map(fetch, work))
    print('valid', sum(result), 'of', len(work))
    raise SystemExit(0 if all(result) else 1)
