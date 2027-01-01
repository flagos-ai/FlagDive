"""Aggregate the sanitized per-attempt projections without pooling arms."""
import csv
import math
import sys
from pathlib import Path


def times(values):
    numbers = sorted(int(x) for x in values if x != '')
    n = len(numbers)
    if not n:
        return '–'
    return f'{numbers[math.ceil(.50*n)-1]}/{numbers[math.ceil(.95*n)-1]} ({n})'


def describe(file):
    rows = list(csv.DictReader(Path(file).read_text().splitlines()))
    if [r['index'] for r in rows] != list('12345') or {r['arm'] for r in rows} != {Path(file).stem}:
        raise ValueError('Bad cohort')
    print(Path(file).stem)
    for keys in [('strict', 'no_retry', 'exact', 'grant1', 'grant2', 'overlap', 'false_finish', 'media'),
                 ('chunks', 'received', 'outside', 'stale', 'stale_submits', 'retries', 'prepared',
                  'joined', 'changed', 'prompt', 'generated')]:
        def count(key):
            return sum((r[key] == 'true') if r[key] in ('true', 'false') else int(r[key]) for r in rows)
        print(' '.join(f'{k}={count(k)}' for k in keys))
    for group in ['first_audio sink silence block1 block2', 'closed1 route1 edit1 resume1',
                  'closed2 route2 edit2 resume2', 'final duration']:
        print(' '.join(k+'='+times(r[k+'_ms'] for r in rows) for k in group.split()))


if __name__ == '__main__':
    for filename in sys.argv[1:]:
        describe(filename)
