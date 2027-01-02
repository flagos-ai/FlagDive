"""Describe paired deltas in ms. Do not pool cancel, late and resume timings."""
import csv
import math
import sys
from pathlib import Path


def timing(rows,key):
    values=sorted(int(r[key]) for r in rows if r[key])
    if not values:
        return '-'
    return '/'.join(str(values[math.ceil(q*len(values))-1]) for q in (.5,.95))


def describe(data):
    if len(data)!=25 or len({(r['arm'],r['index']) for r in data})!=25:
        raise ValueError('Incomplete pairing')
    for arm in dict.fromkeys(r['arm'] for r in data):
        group=[r for r in data if r['arm']==arm]
        if [r['index'] for r in group]!=list('12345'):
            raise ValueError('Wrong group')
        print(arm)
        for prefix in ('default_','off_'):
            counts=[sum(r[prefix+k]=='true' for r in group) for k in ('first','strict','joined','miss')]
            print(prefix,counts,*[timing(group,prefix+k+'_ms') for k in ('first_save','save','final')])
        print('delta',*[timing(group,'delta_'+k+'_ms') for k in ('first_save','save','final')])
    print('matches',*[sum(r[k]=='true' for r in data) for k in ('goal_match','control_match','document_match')])


if __name__=='__main__':
    describe(list(csv.DictReader(Path(sys.argv[1]).read_text().splitlines())))
