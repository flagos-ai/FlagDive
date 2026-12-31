"""Guest-side, offline fixtures and independent scoring. Never imported by the surface."""
import json
import os
from pathlib import Path
import re
import secrets
import signal
import subprocess
import sys
import time

ROOT = Path.home() / 'bench'
GRANT = ROOT / 'grant.json'
TRIAL = ROOT / 'trial.json'
CITIES = ('成都', '广州', '杭州', '上海', '深圳')
# Each selected radio has its own color. Observe from final pixels, no DOM.
COLORS = ('115ea0', '00745f', '6e4399', '944619', '993c5b')


def call(*args):
    return subprocess.check_output(['xdotool', *map(str, args)], text=True, timeout=5).strip()


def screen(path):
    from PIL import ImageGrab
    image = ImageGrab.grab(xdisplay=':0').convert('RGB')
    image.save(path)
    return image


def page(cities, codes, pick):
    title = '选择城市' if pick else '分站编号'
    rows = []
    for i, (city, code) in enumerate(zip(cities, codes)):
        if pick:
            rows.append(f'<label style="--sel:#{COLORS[i]}"><input type=radio name=city>{city}</label>')
        else:
            rows.append(f'<div>{city}<b>{code}</b></div>')
    return f"""<!doctype html><meta charset=utf-8><title>{title}</title>
<style>body{{font:30px sans-serif;background:#eef3f8;color:#183754;max-width:540px;margin:auto;padding:24px}}
h1{{font-size:32px}}label,div{{display:flex;align-items:center;gap:24px;background:white;padding:18px 30px;margin:18px 0;border-radius:9px}}
input{{width:30px;height:30px}}label:has(:checked){{background:var(--sel);color:white}}
b{{font: bold 34px monospace;margin-left:auto;letter-spacing:3px}}</style>
<h1>{title}</h1>{''.join(rows)}"""


def track(state):
    TRIAL.write_text(json.dumps(state))


def launch(state, folder, args, label, x, width, env=None):
    with (folder/(label+'.log')).open('wb') as log:
        proc = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                                start_new_session=True, env=env)
    state['groups'].append(proc.pid)
    track(state)
    for i in range(60):
        if proc.poll() is not None:
            raise RuntimeError(label+' exited')
        try:
            win = int(call('search', '--onlyvisible', '--pid', proc.pid).splitlines()[-1])
            if int(call('getwindowpid', win)) == proc.pid:
                break
        except (IndexError, ValueError, subprocess.CalledProcessError):
            pass
        time.sleep(.2)
    else:
        raise RuntimeError('window not found')
    call('windowactivate', '--sync', win)
    call('windowsize', win, width, 694)
    call('windowmove', win, x, 28)
    state['windows'][win] = proc.pid
    return win


def material(previous=None):
    if previous is None:
        rng = secrets.SystemRandom()
        return rng.sample(CITIES, len(CITIES)), rng.sample(range(10000,100000), len(CITIES))
    if not re.fullmatch('[a-z][a-z0-9-]{0,39}', previous):
        raise ValueError('invalid paired trial')
    data = json.loads((ROOT / previous / 'material.json').read_text())
    cities, codes = data['cities'], data['codes']
    if (not isinstance(cities, list) or sorted(cities) != sorted(CITIES)
            or not isinstance(codes, list) or len(codes) != len(CITIES)
            or any(type(n) is not int or not 10000 <= n <= 99999 for n in codes)
            or len(set(codes)) != len(CITIES)):
        raise ValueError('invalid paired material')
    return cities, codes


def check_editor(win):
    # A recovery dialog can share the editor PID and accept focus.
    title = call('getwindowname', win)
    geometry = dict(line.split('=', 1) for line in
                    call('getwindowgeometry', '--shell', win).splitlines() if '=' in line)
    if ('trial.txt' not in title or int(geometry['HEIGHT']) < 600
            or int(geometry['WIDTH']) < 420):
        raise RuntimeError('expected the blank trial document, not a dialog')


def setup(name, task, previous=None):
    if TRIAL.exists() or GRANT.exists() or task not in ('pick','copy'):
        raise ValueError('occupied or invalid task')
    folder = ROOT / name
    folder.mkdir(mode=0o700)
    cities, codes = material(previous)
    call('mousemove', 4, 4)
    (folder/'source.html').write_text(page(cities,codes,task=='pick'))
    (folder/'trial.txt').write_text('')
    state = dict(name=name, task=task, groups=[], windows={}, write=None)
    track(state)
    (folder/'material.json').write_text(json.dumps(dict(cities=cities,codes=codes)))
    if task == 'copy':
        # Each run gets private autosave data. Leave older recoverable files untouched.
        env = dict(os.environ, XDG_DATA_HOME=str(folder/'editor-data'), GSETTINGS_BACKEND='memory')
        state['write'] = launch(state, folder, ['mousepad','--disable-server', str(folder/'trial.txt')],
                                'editor',530,480,env=env)
    browser = launch(state, folder, ['chromium','--no-first-run','--no-default-browser-check',
                     '--disable-background-networking','--disable-sync','--password-store=basic',
                     '--disable-features=Translate','--lang=en-US','--user-data-dir='+str(folder/'profile'),
                     '--app='+(folder/'source.html').as_uri()], 'browser',6 if task=='copy' else 132,
                     498 if task=='copy' else 750)
    time.sleep(1)
    if int(call('getactivewindow')) != browser:
        raise RuntimeError('unexpected focus')
    if task == 'copy':
        check_editor(state['write'])
    track(state)
    screen(folder/'before.png')
    GRANT.write_text(json.dumps(dict(token=secrets.token_hex(16), windows=state['windows'],
                                     write=state['write'], expires=time.time()+105)))


def end(name):
    state = json.loads(TRIAL.read_text())
    if state['name'] != name:
        raise RuntimeError('not the requested trial')
    GRANT.unlink(missing_ok=True)
    folder=ROOT/name
    try:
        final=screen(folder/'after.png')
        material=json.loads((folder/'material.json').read_text())
        target=material['cities'].index('杭州')
        if state['task']=='pick':
            counts=final.getcolors(final.width*final.height)
            colors={bytes(rgb).hex():n for n,rgb in counts}
            selected=[i for i,c in enumerate(COLORS) if colors.get(c,0)>4000]
            result=dict(exact=selected==[target],selected=selected,target=target)
        else:
            answer=str(material['codes'][target])
            data=(folder/'trial.txt').read_bytes()
            result=dict(exact=data in [answer.encode(),(answer+'\n').encode()],saved=bool(data),target=target)
        (folder/'grade.json').write_text(json.dumps(result))
        print(json.dumps(result))
    finally:
        # Reap only process groups created by this run, never a user document.
        for pid in state['groups']:
            try:
                if os.getpgid(pid)==pid:
                    os.killpg(pid,signal.SIGTERM)
            except ProcessLookupError:
                pass
        time.sleep(.6)
        TRIAL.unlink()


if __name__=='__main__':
    op, name, *args=sys.argv[1:]
    if not re.fullmatch('[a-z][a-z0-9-]{0,39}',name) or os.geteuid()==0:
        raise ValueError('invalid test account or trial')
    if op=='start':
        if TRIAL.exists() or GRANT.exists():
            raise SystemExit("occupied")
        try:
            setup(name,*args)
        except Exception:
            # A process may have started before its window came up. Never
            # clean another run's windows or count setup as a model attempt.
            if TRIAL.exists() and json.loads(TRIAL.read_text())['name']==name:
                end(name)
            raise
    elif op=='end':
        end(name)
    else:
        raise ValueError('invalid fixture operation')
