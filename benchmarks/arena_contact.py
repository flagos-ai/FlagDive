"""Post-run evidence only. No inference, gameplay input, score or feedback."""
import hashlib
import json
import re
import sys
from pathlib import Path


def first_click(events):
    """Bind a closed trace's first delivery to its source, never the desired target."""
    if not events or events[-1]['type'] != 'result':
        raise ValueError("Unfinished attempt")
    posts = [e for e in events if e['type'] == 'input.posted']
    if not posts or posts[0]['seq'] != 1:
        return None
    first = posts[0]
    captures, slots, accepted, unit = {}, {}, 0, 0
    horizon = request = point = None
    for e in events:
        kind = e['type']
        if kind == 'capture':
            captures[e['id']] = e
        elif kind == 'frame' and not e.get('retired') and e['app'] != 'Mask':
            slots[e['index']] = captures[e['capture_id']]
        elif kind == 'image.accepted':
            if e['index'] != accepted:
                raise ValueError("Broken acceptance clock")
            accepted += 1
        elif kind == 'unit.done':
            unit += 1
        elif kind in ('rtc.gap', 'rtc.backpressure') or (
                kind == 'wire' and e['kind'] == 'response.done' and e.get('status') == 'cancelled'):
            slots.clear()
            horizon = None
        elif kind == 'tool_call' and e['id'] == first['id']:
            if e.get('name')!='click':
                return None
            value=e.get('args',{}).get('point')
            if not isinstance(value,str):
                return None
            value=value.strip()
            if value.startswith('[') and value.endswith(']'):
                value=value[1:-1]
            if not re.fullmatch(r'[0-9]{1,4}, ?[0-9]{1,4}',value):
                return None
            x,y=map(int,value.split(','))
            if max(x,y)>1000:
                return None
            # Positive integer equivalent of the live tool's Math.round.
            point=[(x*1279+500)//1000,(y*799+500)//1000]
            slot = min(accepted, 10*(unit+1))-1
            if slot >= unit*10 and slot in slots:
                horizon = dict(unit=unit, slot=slot, serial=slots[slot]['serial'])
        elif kind == 'input.request' and e['id'] == first['id']:
            if e['action'] != 'click' or not horizon or e.get('decision') != horizon or e.get('at') != point:
                return None
            request = e
        elif e is first:
            if not request or not horizon or request['seq'] != first['seq']:
                return None
            source = slots[horizon['slot']]
            at_post = captures[request['frame']]
            if (source['epoch'] != at_post['epoch'] or source['stamp'] != at_post['stamp'] or
                    not source['serial'] <= request['observed'] <= at_post['serial'] <= first['through']):
                return None
            return dict(at=request['at'], digest=source['stamp'], through=first['through'])
    return None


def closed(root, private):
    from benchmarks import arena, arena_batch
    plan = json.loads((root/'plan.json').read_text())
    arena.fields(plan, order=list(arena.TASKS))
    arena.fields(plan['config'], source='display', track='solo', hz=10, unit_ms=1000)
    if private:
        arena.require(json.loads((root/'audit.json').read_text()) == arena_batch.audit(root),
                      'Missing final cohort audit')
    for code in plan['order']:
        if not (root/(code+'.exit')).is_file():
            break
        folder = root/code
        data, _ = arena_batch.review(folder, plan)
        events = list(map(json.loads, (folder/'events.jsonl').read_text().splitlines()))
        record = first_click(events) if data['complete'] and data['media_drained'] else None
        captures = [e for e in events if e['type']=='capture']
        summary = dict(code=code, frames=data['frames'], accepted=data['accepted'],
                       source_images=len(set(e['stamp'] for e in captures)),
                       terminal=any(e['type']=='operator.cutoff' for e in events),
                       export=data['export_status'], bound=bool(record))
        if record:
            later = [e for e in captures if e['serial'] > record['through']]
            summary.update(after=len(later), different=sum(e['stamp']!=record['digest'] for e in later))
        if not private:
            print(json.dumps(summary))
        elif record:
            lobby, = [e for e in events if e['type']=='lobby']
            print(json.dumps(dict(code=code, content=plan['content'], browser=lobby['browser'],
                                  prompt=lobby['prompt_sha256'], **record)))


def hit_test(page, view, record):
    """Only classify an exact, stable reproduction. Never return DOM data or a better point."""
    def matches():
        return hashlib.sha256(view.capture()[0]).hexdigest() == record['digest']
    if not matches():
        return 'unmatched'
    state = page.evaluate("""([x,y]) => {
      const el=document.elementFromPoint(x,y);
      if (!el || !document.hasFocus() || devicePixelRatio!==1) return 'unavailable';
      const control=el.closest('button, a[href], label, input, select, textarea, summary, [role=button]');
      if (control) return 'control';
      return getComputedStyle(el).cursor==='pointer'?'pointer':'unmarked';
    }""", record['at'])
    return state if matches() else 'unstable'


def guest():
    # Run only on the disposable Linux operator after it has fully exited.
    from contextlib import closing
    from arena import TASKS, VIEW, lobby, require
    from host import live_driver, tree_hash
    from private_view import PrivateView
    root = Path('skydive-arena').resolve()
    digest = tree_hash(root)
    with live_driver() as pw:
        browser = pw.chromium.launch(executable_path='/usr/bin/chromium', chromium_sandbox=True,
            headless=False, args=['--window-position=0,0','--window-size=1280,940'])
        try:
            for row in sys.stdin:
                r = json.loads(row)
                require(r['code'] in TASKS and digest == r['content'] and r['browser'] == browser.version,
                        'Unmatched assets or browser')
                page = browser.new_page(viewport=VIEW, offline=True, accept_downloads=False)
                try:
                    with closing(PrivateView(page)) as view:
                        text = lobby(page, root/'index.html', r['code'])
                        require(hashlib.sha256(text.encode()).hexdigest()==r['prompt'], 'Wrong lobby')
                        page.wait_for_timeout(600)
                        verdict = hit_test(page, view, r)
                        print(json.dumps(dict(code=r['code'], surface=verdict)), flush=True)
                finally:
                    page.close()
        finally:
            browser.close()


if __name__ == '__main__':
    if sys.argv[1:]==['--guest']:
        guest()
    elif len(sys.argv)==3 and sys.argv[1] in ('--summary','--private'):
        closed(Path(sys.argv[2]),sys.argv[1]=='--private')
    else:
        raise SystemExit('Use --summary DIR, --private DIR or --guest')
