"""Two processes on a new private X server. Only synthetic local documents."""
import base64
import hashlib
import html
import io
import json
import os
from pathlib import Path
import subprocess as sp
import sys
import threading
import time

from PIL import ImageGrab


def x(*args):
    return sp.check_output(['xdotool', *map(str, args)], timeout=2, text=True).strip()


def focus(wid):
    x('windowraise', wid, 'windowfocus', '--sync', wid)
    if x('getwindowfocus') != wid:
        raise RuntimeError('Focus unavailable')


def capture():
    return ImageGrab.grab(xdisplay=os.environ['DISPLAY']).convert('RGB')


lock = threading.Lock()


def emit(**fields):
    with lock:
        print(json.dumps(fields, ensure_ascii=False), flush=True)


def camera(folder, stop):
    i, tick = 0, time.monotonic()
    while not stop.is_set():
        image = capture()
        stamp = time.time_ns()//1000000
        buf = io.BytesIO()
        image.save(buf, 'PNG', compress_level=1)
        payload = buf.getvalue()
        if not i:
            (folder/'initial.png').write_bytes(payload)
        emit(frame=i, wall=stamp, png=base64.b64encode(payload).decode())
        i += 1
        tick += .1
        stop.wait(max(0, tick-time.monotonic()))


def run(folder, rows, procs, stop):
    if os.environ.get('AB_ISOLATED') != 'yes' or not os.environ['DISPLAY'].startswith(':'):
        raise RuntimeError('Disposable X server required')
    ready = os.environ.get('LIVE_READY') == 'yes'
    doc = folder/'Note.txt'
    doc.touch(exist_ok=False)
    page = folder/'Directory.html'
    table = ''.join('<tr><td>'+html.escape(r['field'])+'</td><td>'+html.escape(r['value'])+'</td></tr>' for r in rows)
    page.write_text('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Directory</title>'
                    '<style>body{font-family:sans-serif;background:#fafafa;color:#182334}'
                    'table{margin:18px auto;font-size:34px;border-collapse:collapse}'
                    'td,th{padding:10px 32px;border:1px solid #8595ac}th{background:#d6e5ef}</style>'
                    '</head><body><table><tr><th>物品</th><th>编号</th></tr>'+table+'</table></body></html>')
    for cmd in [['mousepad','--disable-server',str(doc)], ['netsurf-gtk',page.as_uri()]]:
        procs.append(sp.Popen(cmd, stdin=sp.DEVNULL, stdout=sys.stderr))
    windows = {}
    for name, proc in zip(('editor','browser'),procs):
        for _ in range(70):
            try:
                wid, = x('search','--onlyvisible','--pid',proc.pid).splitlines()
                if name == 'editor' and 'Note.txt' not in x('getwindowname',wid):
                    raise ValueError()
                if name == 'browser' and 'Directory' not in x('getwindowname',wid):
                    raise ValueError()
                break
            except (ValueError, sp.CalledProcessError):
                time.sleep(.05)
        else:
            raise RuntimeError('Missing window')
        x('windowmove',wid,0,0,'windowsize',wid,960,640)
        windows[name] = wid
    focus(windows['browser'] if rows else windows['editor'])
    x('mousemove',949,622)
    time.sleep(.3)
    thread=threading.Thread(target=camera,args=(folder,stop),daemon=True)
    thread.start()

    def front():
        wid = x('getwindowfocus')
        for app,window in windows.items():
            if window == wid and x('getwindowpid',wid) == str(procs[app=='browser'].pid):
                return app
        raise RuntimeError('Unknown foreground')

    for line in sys.stdin:
        op = json.loads(line)
        if op['name']=='close':
            break
        edges={}
        prior=front()
        result='observed'
        if op['name']=='switch_app':
            focus(windows['browser' if prior=='editor' else 'editor'])
            result='visible'
        elif op['name']=='type':
            text=op['text']
            if not isinstance(text,str) or not 0<len(text)<=512 or any(ord(c)<32 and c!='\n' for c in text):
                raise ValueError('Invalid text')
            if prior!='editor':
                result='focus_denied'
            elif doc.read_text()==text:
                result='unchanged'
            else:
                with sp.Popen(['xclip','-selection','clipboard','-in','-quiet','-loops','0'],
                              stdin=sp.PIPE,stdout=sp.DEVNULL,stderr=sp.DEVNULL) as clip:
                    try:
                        clip.stdin.write(text.encode())
                        clip.stdin.close()
                        if ready:
                            if op.get('guard') is not True:
                                raise RuntimeError('Guarded editor required')
                            from write_fence import await_match
                            # Only the synthetic clipboard of this fresh X server.
                            def selection():
                                return sp.run(['xclip','-selection','clipboard','-out'],
                                    stdout=sp.PIPE,stderr=sp.DEVNULL,timeout=.3).stdout
                            await_match(selection, text.encode())
                            title = x('getwindowname',windows['editor'])
                            if '*' in title:
                                raise RuntimeError('Dirty editor')
                        else:
                            time.sleep(.04)
                        if front()!='editor':
                            raise RuntimeError('Lost foreground')
                        from write_fence import command, clock
                        pasted = command(op, edges, 'paste',
                            lambda: x('key','--clearmodifiers','ctrl+a','ctrl+v'), emit)
                        if pasted:
                            if ready:
                                await_match(lambda: '*' in x('getwindowname',windows['editor']), True)
                                edges['modified'] = clock()
                            else:
                                time.sleep(.15)
                    finally:
                        if clip.poll() is None:
                            clip.terminate()
                if not ready:
                    time.sleep(.07)
                if front()!='editor':
                    raise RuntimeError('Lost foreground')
                if not pasted:
                    result='cancelled'
                elif not command(op, edges, 'save',
                        lambda: x('key','--clearmodifiers','ctrl+s'), emit):
                    result='dirty'
                else:
                    for _ in range(40):
                        if doc.read_text() in (text,text+'\n'):
                            break
                        time.sleep(.025)
                    else:
                        capture().save(folder/'unverified.png')
                        raise RuntimeError('Unverified save')
                    result='saved'
                    edges['disk_seen']=clock()
                    if ready:
                        await_match(lambda: x('getwindowname',windows['editor']), title)
                        edges['clean'] = clock()
        elif op['name'] not in ('observe','finish'):
            raise ValueError('Unknown operation')
        if not ready or op['name']=='switch_app':
            time.sleep(.08)
        current=front()
        if result in ('visible','saved'):
            capture().save(folder/('effect-'+str(op['seq'])+'.png'))
        if ready and current=='editor' and result=='observed' and '*' in x('getwindowname',windows['editor']):
            raise RuntimeError('Dirty editor')
        emit(seq=op['seq'], app=current, changed=prior!=current, status=result, edges=edges,
             hash=hashlib.sha256(doc.read_bytes()).hexdigest())
    stop.set()
    thread.join(1)


if __name__=='__main__':
    procs=[]
    stop=threading.Event()
    try:
        config=json.loads(input())
        run(Path.cwd(),config['source'],procs,stop)
    finally:
        stop.set()
        for p in procs:
            if p.poll() is None:
                p.terminate()
            try:
                p.wait(timeout=1)
            except sp.TimeoutExpired:
                p.kill()
                p.wait()
