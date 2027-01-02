"""Read software playout traces without mistaking idle cancellation for a stop."""
from collections import defaultdict
import json
from pathlib import Path
import sys


def measure(events, chunks_expected=55):
    groups = defaultdict(list)
    for item in events:
        groups[item['case']].append(item)
    results = []
    for n in range(1, 6):
        for prefix in ('backchannel', 'interrupt'):
            case = prefix + str(n)
            rows = groups[case]
            packets = [p for p in rows if p['kind'] == 'packet']
            chunks = [c for c in rows if c['kind'] == 'chunk']
            closed = [c for c in chunks if c['goals']]
            result = dict(case=case, chunks=len(chunks), packets=len(packets), goals=len(closed),
                          first_audio=packets[0]['ms'] if packets else None,
                          stale=sum(x['kind'] == 'late_audio' for x in rows))
            results.append(result)
            if not rows or rows[-1]['kind'] != 'end' or len(chunks) != chunks_expected:
                result['status'] = 'incomplete'
                continue
            trigger = next((x for x in rows if x['kind'] == 'scheduled'), None)
            if not trigger:
                result['status'] = 'no-trigger'
                continue
            onset, epoch = trigger['onset'], trigger['epoch']
            clears = [x for x in rows if x['kind'] == 'cancel' and x['epoch'] > epoch]
            playing = any(p['start'] <= onset < p['end'] and p['epoch'] == epoch for p in packets)
            result.update(onset=onset, subsequent_packets=sum(p['epoch'] > epoch for p in packets))
            if not playing or (clears and clears[0]['ms'] <= onset):
                result['status'] = 'missed-overlap'
                continue
            if not clears:
                result['status'] = 'no-clear'
                continue
            clear = clears[0]
            result.update(status='active-clear' if clear['pending'] > 0 else 'idle-clear',
                          clear_ms=round(clear['ms']-onset, 2), pending_ms=clear['pending'],
                          reason=clear['reason'])
    return results


if __name__ == '__main__':
    for row in measure(map(json.loads, Path(sys.argv[1]).read_text().splitlines())):
        print(json.dumps(row))
