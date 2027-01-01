"""Matched attempt summary. Never impute a recovery time for a failed trial."""
import csv
import math
import sys
from pathlib import Path


def p(values):
    values = sorted(int(x) for x in values if x != '')
    if not values:
        return '-'
    n = len(values)
    return '/'.join(str(values[math.ceil(q * n) - 1]) for q in (.50, .95)) + f'({n})'


def report(files):
    series = {}
    for filename in files:
        arm = Path(filename).stem
        if arm in series:
            raise ValueError('Duplicate series')
        rows = list(csv.DictReader(Path(filename).read_text().splitlines()))
        if [r['index'] for r in rows] != list('12345') or any(r['arm'] != arm for r in rows):
            raise ValueError('Unmatched trial')
        series[arm] = rows
        print(arm)
        for names in ('strict first exact paused resumed restored prepared joined miss active',
                      'writes outside stale stale_submits stale_reads false_finish retries sent accepted received'):
            def count(key):
                return sum(r[key] == 'true' if r[key] in ('true', 'false') else int(r[key]) for r in rows)
            print(' '.join(f'{k}={count(k)}' for k in names.split()))
        for names in ('audio_onset sink_onset save_onset', 'first_audio first_save block sink pause', 'closed route post_route issue save final'):
            print(' '.join(k + '=' + p(r[k + '_ms'] for r in rows
                                      if k not in ('issue', 'save', 'final') or r['strict'] == 'true')
                           for k in names.split()))
    for test in ('saved-parallel', 'saved-lead'):
        if 'saved-serial' not in series or test not in series:
            continue
        print('serial minus', test)
        pairs = [(a, b) for a, b in zip(series['saved-serial'], series[test])
                 if a['strict'] == b['strict'] == 'true']
        for k in ['issue_ms', 'save_ms', 'final_ms']:
            delta = [int(a[k]) - int(b[k]) for a, b in pairs]
            print(k, delta, 'paired savings', p(delta), 'excluding first index',
                  p(int(a[k]) - int(b[k]) for a, b in pairs if a['index'] != '1'))


if __name__ == '__main__':
    report(sys.argv[1:])
