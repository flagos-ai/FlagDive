"""Stage native apps and lockfile dependencies without changing the host."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import tarfile
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import unquote, urlsplit

NODE = 'https://registry.npmjs.org/node-linux-x64/-/node-linux-x64-22.22.0.tgz'
NODE_SHA = 'sha512-IUPhYvEZMuxK5isuiosZwtFGZb7Q/M12pG3JrWF12azSAxSnAoRira5Nlt6FuWvxQJglRQVltLoBwPNPOUYXKw=='


def ubuntu():
    wanted = {unquote(line.split("'")[1].split('/ubuntu/')[1])
              for line in Path('plan.log').read_text().splitlines() if line.startswith("'http")}
    packages = {}
    for release in Path('lists').glob('*_InRelease'):
        subprocess.run(['gpgv', '--keyring', '/usr/share/keyrings/ubuntu-archive-keyring.gpg',
                        str(release)], check=True)
        for area in ('main', 'universe'):
            data = Path(str(release).replace('InRelease', area+'_binary-amd64_Packages')).read_bytes()
            digest = hashlib.sha256(data).hexdigest()
            if [digest, str(len(data)), area+'/binary-amd64/Packages'] not in [
                    line.split() for line in release.read_text().splitlines()]:
                raise ValueError('Invalid package index')
            for entry in data.decode().split('\n\n'):
                if 'Filename: ' not in entry:
                    continue
                name = entry.split('Filename: ', 1)[1].splitlines()[0]
                if name in wanted:
                    packages[name] = entry.split('SHA256: ', 1)[1].splitlines()[0]
    if not wanted or wanted != packages.keys():
        raise ValueError('Unverified package plan')
    return packages


def stage(item):
    name, expected = item
    if name.startswith('pool/'):
        urls = ['https://'+base+'/ubuntu/'+name for base in
                ['mirrors.tuna.tsinghua.edu.cn', 'mirrors.aliyun.com', 'archive.ubuntu.com']]
        path = Path('debs')/Path(name).name
        check = lambda f: hashlib.sha256(f.read_bytes()).hexdigest() == expected
    else:
        if urlsplit(name).hostname != 'registry.npmjs.org' or not name.startswith('https://'):
            raise ValueError(name)
        urls = [name]
        path = Path('packages')/(hashlib.sha256(name.encode()).hexdigest()+'.tgz')
        alg, digest = expected.split('-', 1)
        if alg != 'sha512':
            raise ValueError(alg)
        check = lambda f: hashlib.sha512(f.read_bytes()).digest() == base64.b64decode(digest)
    if path.exists():
        if not check(path):
            raise ValueError(str(path))
        return path
    tmp = path.with_suffix('.part')
    for url in urls:
        if not subprocess.call(['curl', '-fsSL', '--proto', '=https', '--connect-timeout', '10',
                                '--max-time', '100', '--retry', '1', '-o', str(tmp), url]) and check(tmp):
            tmp.replace(path)
            return path
    print('Failed', name)
    return None


if __name__ == '__main__':
    packages = json.loads(Path('package-lock.json').read_text())['packages']
    jobs = ubuntu()
    jobs.update({info['resolved']:info['integrity'] for loc, info in packages.items() if loc})
    jobs[NODE] = NODE_SHA
    Path('packages').mkdir(exist_ok=True)
    with ThreadPoolExecutor(max_workers=10) as workers:
        paths = dict(zip(jobs, workers.map(stage, jobs.items())))
    if not all(paths.values()):
        raise SystemExit('Incomplete artifacts')
    Path('desktop.lock').write_text(json.dumps(jobs, sort_keys=True, indent=2))
    for loc, info in [('runtime', dict(resolved=NODE)), *list(packages.items())]:
        if not loc:
            continue
        if '..' in Path(loc).parts or Path(loc).is_absolute():
            raise ValueError(loc)
        dest = Path('project')/loc
        dest.mkdir(parents=True, exist_ok=True)
        with tarfile.open(paths[info['resolved']]) as tgz:
            for member in tgz:
                prefix = loc.split('/')[-1] if loc.startswith('node_modules/@types/') else 'package'
                if member.isdir() and member.name == prefix:
                    continue
                if not member.name.startswith(prefix+'/') or not (member.isfile() or member.isdir()):
                    raise ValueError(member.name)
                member.name = member.name[len(prefix)+1:]
                tgz.extract(member, path=dest, filter='data')
    print('Staged', len(jobs), 'artifacts')
