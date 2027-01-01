"""Reduce a private preview log. Counts do not imply correct task content."""
from collections import defaultdict
import csv
import json
import math
from pathlib import Path
import sys

from overlap_stats import measure


def percentile(values, q):
    return sorted(values)[math.ceil(q*len(values))-1] if values else None


def summarize(events):
    groups = defaultdict(list)
    for item in events:
        groups[item['case']].append(item)
    overlap = {x['case']: x for x in measure(events, chunks_expected=44)}
    for n in range(1, 6):
        for prefix in ['input', 'backchannel', 'interrupt']:
            case = f'{prefix}{n}'
            rows = groups[case]
            start = next((e for e in rows if e['kind'] == 'start'), {})
            samples = start.get('samples', 0)
            chunks = [e for e in rows if e['kind'] == 'chunk']
            expected = (math.ceil(samples/16000)+4)*2 if prefix == 'input' else 44
            complete = bool(start and rows[-1]['kind'] == 'end' and
                            [e['seq'] for e in chunks] == list(range(expected)) and
                            all(e['send'] >= (e['seq']+1)*500-1 for e in chunks))
            steps = [e['step'] for e in chunks]
            packets = [e for e in rows if e['kind'] == 'packet']
            calls = [e for e in chunks for _ in e['goals']]
            delta = round(calls[0]['ms']-samples/16, 2) if calls else None
            info = overlap.get(case, {})
            first = packets[0]['ms'] if packets else None
            yield dict(case=case, chunks=len(chunks), expected=expected,
                       status=info.get('status','complete') if complete else 'incomplete',
                       ready_ms=start.get('ready_ms'), first_pcm_ms=first,
                       pcm_minus_wav=round(first-samples/16, 2) if first is not None else None,
                       calls=len(calls), call_minus_wav=delta,
                       rejected=sum(e['kind']=='invalid' for e in rows),
                       step_p50=percentile(steps, .5), step_p95=percentile(steps, .95),
                       slow_steps=sum(v>500 for v in steps),
                       max_lag=max((round(e['send']-(e['seq']+1)*500, 2) for e in chunks), default=None),
                       onset=info.get('onset'), clear_ms=info.get('clear_ms'),
                       pending_ms=info.get('pending_ms'), subsequent_packets=info.get('subsequent_packets'))


if __name__ == '__main__':
    data = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()
            if line.startswith('{"case":')]
    rows = list(summarize(data))
    if sys.argv[2:] == ['--thinker']:
        rows = [r for r in rows if r['case'].startswith('input')]
    out = csv.DictWriter(sys.stdout, fieldnames=list(rows[0]), lineterminator='\n')
    out.writeheader()
    out.writerows(rows)
