"""Sanitized outcomes for the isolated Live timing probe."""
import csv
import hashlib
import json
import sys
from pathlib import Path

MODES = ('query', 'plain', 'delayed', 'quote', 'context')


def project(slots, data):
    if len(slots)!=27 or len({s['sha'] for s in slots})!=len(slots):
        raise ValueError('Wrong source matrix')
    silent = set()
    keys = []
    for key, slot in enumerate(slots):
        keys.extend((key, False, p) for p in MODES)
        if slot['quiet'] not in silent:
            keys.extend((key, True, p) for p in MODES)
            silent.add(slot['quiet'])
    if [(r['key'],r['muted'],r['mode']) for r in data]!=keys:
        raise ValueError('Missing or out-of-order trials')
    for r in data:
        k,trace=r['key'],r['trace']
        endpoint=slots[k]['quiet']
        opened=next((i-endpoint for i,t in enumerate(trace) if t[1]),None)
        if r['status']!='missing_end' and r['delta']!=len(trace)-1-endpoint:
            raise ValueError('Invalid timing')
        goal=r.get('goal','')
        if bool(goal)!=(r['status']=='closed'):
            raise ValueError('Unbound handoff')
        yield dict(key=k,muted=int(r['muted']),profile=r['mode'],endpoint=endpoint,
                   status=r['status'],first_open=opened,delta=r.get('delta'),
                   error='/'.join(r.get('errors',[])),turn_end=int(any(t[2] for t in trace)),
                   ms=r.get('ms'),peak_mib=r['peak_mib'],
                   label=hashlib.sha256(goal.encode()).hexdigest()[:16] if goal else '')


if __name__=='__main__':
    sources=json.loads(Path(sys.argv[1]).read_text())
    records=[json.loads(x) for x in Path(sys.argv[2]).read_text().splitlines()]
    rows=list(project(sources,records))
    table=csv.DictWriter(sys.stdout,rows[0].keys(),lineterminator='\n')
    table.writeheader()
    table.writerows(rows)
