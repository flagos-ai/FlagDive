"""Stage Linux wheels only, with pinned sizes and SHA-256, in a private lab directory."""
import hashlib
import json
from pathlib import Path
import sys
import subprocess
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit


def verified(path, size, digest):
    if not path.is_file() or path.stat().st_size != size:
        return False
    sha = hashlib.sha256()
    with path.open('rb') as stream:
        for data in iter(lambda: stream.read(2**20), b''):
            sha.update(data)
    return sha.hexdigest() == digest


def download(entry):
    name, (size, digest, url) = entry
    target = Path('wheels') / name
    if target.name != name or not name.endswith('.whl') or urlsplit(url).hostname != 'files.pythonhosted.org':
        raise ValueError('Unexpected artifact')
    if verified(target, size, digest):
        return True
    part = target.with_suffix('.part')
    for mirror in ('https://pypi.tuna.tsinghua.edu.cn', 'https://mirrors.aliyun.com/pypi',
                   'https://mirrors.cloud.tencent.com/pypi', 'https://files.pythonhosted.org'):
        candidate = mirror + urlsplit(url).path
        if verified(part, size, digest):
            break
        if part.exists() and part.stat().st_size >= size:
            part.unlink()
        result = subprocess.run(['curl', '--proto', '=https', '-LfsS', '--connect-timeout', '20',
                                 '--speed-time', '60', '--speed-limit', '2048', '--max-time', '1800',
                                 '-C', '-', '-o', str(part), candidate])
        if result.returncode == 33 and part.is_file():
            part.unlink()
    if not verified(part, size, digest):
        print('incomplete', name, flush=True)
        return False
    part.replace(target)
    print('verified', name, size, flush=True)
    return True


if __name__ == '__main__':
    jobs = json.loads(Path('wheels.json').read_text())
    Path('wheels').mkdir(exist_ok=True)
    if sys.argv[1:] == ['--verify']:
        if {p.name for p in Path('wheels').glob('*.whl')} != set(jobs):
            raise SystemExit('Missing or unpinned wheel')
        for name, (size, digest, _) in jobs.items():
            path = Path('wheels') / name
            if path.is_symlink() or not verified(path, size, digest):
                raise SystemExit(f'Invalid wheel {name}')
        print(f'Checked {len(jobs)} pinned wheels')
        raise SystemExit(0)
    if len(sys.argv) != 1:
        raise SystemExit('Usage: fetch.py [--verify]')
    with ThreadPoolExecutor(max_workers=12) as pool:
        ordered = sorted(jobs.items(), key=lambda pair: -pair[1][0])
        results = list(pool.map(download, ordered))
    print('valid', sum(results), 'of', len(jobs))
    raise SystemExit(0 if all(results) else 1)
