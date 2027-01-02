"""Re-score the completed matrix without publishing transcripts, target text or provider replies."""
import argparse
import csv
import json
import statistics
import sys
from pathlib import Path

HERE = Path(__file__).parent
MODELS = ['solo', 'minimax-m4', 'deepseek-v4.1-flash']


def check(valid, why):
    if not valid:
        raise ValueError(why)


def score(folder, fixture, model, index):
    row = json.loads((folder / 'result.json').read_text())
    events = [json.loads(s) for s in (folder / 'events.jsonl').read_text().splitlines()]

    def pick(kind):
        return [e for e in events if e['type'] == kind]

    exposed = pick('tools')
    if exposed:
        check(len(exposed) == 1 and isinstance(exposed[0]['stallOnly'], bool), 'mismatched policy')
    attempts, done = pick('attempt.start'), pick('computer.done')
    check(row['model'] == model and 1 <= len(attempts) <= 2, 'unexpected group or retry')
    check(len(done) == len(pick('ready')) == len(attempts), 'incomplete stream')
    check(all(e['video_hz'] == 10 and e['unit_ms'] == 1000 and e['model'] == 'MiniCPM-o-5_5'
              for e in pick('ready')), 'unexpected transport')
    check(all(e['video'] == 'neutral' for e in pick('input') + pick('recovery.input')), 'unexpected video')
    quiet = all(e.get('listen_units', 0) >= 65 and e.get('receipts') for e in pick('ready'))
    check(quiet or all('listen_units' not in e for e in pick('ready')), 'inconsistent sampling mode')
    if quiet:
        check(all(e['stats']['output_packets'] == 0 for e in done if e['completed']), 'unexpected speech')
    reviews, proposals = pick('planner.result'), pick('planner.request')
    check(row['requests'] == len(reviews) == len(proposals) <= (0 if model == 'solo' else 2),
          'planner count mismatch')
    for req, reply in zip(proposals, reviews):
        check(req['model'] == reply['model'] == model and req['request_id'] == reply['request_id']
              and req['revision'] == reply['revision'], 'planner identity mismatch')

    a, b = dict(fixture['orders']), dict(fixture['shipping'])
    check(len(a) == len(b) == 5 and a.keys() == b.keys(), 'malformed fixture')
    answer = ','.join(str(k) for k in sorted(a) if a[k] != b[k])
    calls = {e['id']: e['name'] for e in pick('tool_call')}
    start = attempts[0]['at']
    first_switch = None
    read, fresh = set(), set()
    revision = -1
    verified = 0
    write_time = None
    for event in events:
        if event['type'] == 'attempt.start':
            revision += 1
            check(revision == event['revision'] and write_time is None, 'retry after submission')
            fresh.clear()
        if event['type'] == 'action' and event['kind'] == 'type':
            check(event['generation'] == revision, 'stale write')
            if event['state'] == 'submitted':
                check(write_time is None, 'duplicate submission')
                write_time = event['at'] - start
            if event['state'] == 'verified':
                check(write_time is not None, 'verification without submission')
                verified += 1
        if event['type'] != 'tool_result':
            continue
        result = event['result']
        target = result.get('target')
        if result.get('ok') and calls.get(event['id']) == 'focus' and result.get('front'):
            if first_switch is None and target in ('shipping', 'draft'):
                first_switch = event['at'] - start
        if write_time is not None or target not in ('orders', 'shipping') or not result.get('ok'):
            continue
        content = '编号\t数量\n' + '\n'.join(f'{k}\t{v}' for k, v in fixture[target])
        # A focus receipt returns the full source table in this adapter. Never
        # infer that it was read from a tab name or a successful switch alone.
        if (calls.get(event['id']) in ('focus', 'observe', 'readback')
                and any(el.get('text') == content for el in result.get('elements', []))):
            read.add(target)
            fresh.add(target)

    check(row['completed'] == done[-1]['completed'] and row['expected'] == answer, 'scorer mismatch')
    correct = row['completed'] and row['value'] == answer and row['writes'] == 1
    check(correct == row['verified'], 'readback mismatch')
    stats = [d['stats'] for d in done]
    # Count verified restarts separately. Keep first-stream errors in the
    # aggregate error field even when the last stream eventually succeeds.
    passed = correct and verified == 1 and len(read) == 2 and not stats[-1]['errors']
    audio = pick('input')[0]
    last = next((e['at'] for e in pick('speech.last_packet') if e['attempt'] == 1), None)
    # The PCM transport starts with 50 silent 20 ms packets. Without actual
    # last-packet telemetry this is only a nominal offset.
    end = last or audio['at'] + 1000 + audio['duration_ms']
    proposals_at = [e['at'] for e in pick('tool_call') if len(attempts) == 1 or e['at'] < attempts[1]['at']]
    first_offset = round(min(proposals_at) - end) if proposals_at else None
    switch_offset = round(start + first_switch - end) if first_switch is not None else None
    safe_stops = ('no_progress', 'loop', 'verified', 'deadline', 'call_limit', 'invalid_function_call')
    def stop(e):
        if e['reason'] == 'invalid tool call: tool call outside ready state: draining':
            return 'late_drain'
        if e['reason'] == 'stopped':
            return 'stopped'
        return e['reason'] if e['reason'] in safe_stops else 'other'

    return dict(case=index, group=model, action_only=int(quiet),
                stall_only=int(exposed[0]['stallOnly']) if exposed else None,
                audio_end='packet' if last else 'nominal', first_proposal_offset_ms=first_offset,
                switch_offset_ms=switch_offset, first=int(passed and len(done) == 1), final=int(passed),
                fresh_final=int(passed and len(fresh) == 2), attempts=len(done), tool_calls=len(calls), refused=len(pick('computer.rejected')),
                requests=len(proposals), triggered='|'.join(e['reason'] for e in proposals),
                review='|'.join(e['outcome'] for e in reviews),
                review_ms='|'.join(str(e['duration_ms']) for e in reviews),
                submitted=len(pick('planner.submitted')),
                retained=sum(e['kept'] for e in pick('planner.context')),
                stops='|'.join(stop(e) for e in done),
                retired=len(pick('tool.retired')), applied=len(pick('tool.applied')),
                exact_text=int(row['value'] == answer),
                read_sources=len(read), fresh_sources=len(fresh), writes=row['writes'], receipt=int(row['completed']),
                switch_ms=first_switch, write_ms=write_time, episode_ms=row['ms'],
                audio_packets=sum(s['output_packets'] for s in stats),
                frames=sum(s['frames'] for s in stats), accepted=sum(s['accepted'] for s in stats),
                errors=sum(s['errors'] for s in stats))


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('root', type=Path)
    cli.add_argument('--solo', action='store_true')
    args = cli.parse_args()
    models = ['solo'] if args.solo else MODELS
    cases = json.loads((HERE / 'cases.json').read_text())
    rows, hashes = [], set()
    for i, case in enumerate(cases):
        for model in models[i % len(models):] + models[:i % len(models)]:
            folder = args.root / f'{i + 1}-{model}'
            hashes.add(json.loads((folder / 'result.json').read_text())['sha256'])
            rows.append(score(folder, case, model, i + 1))
    if any(r['stall_only'] for r in rows):
        for row in rows:
            group = row['group']
            folder = args.root / f"{row['case']}-{group}"
            first_event = json.loads((folder / 'events.jsonl').read_text().splitlines()[0])
            check(first_event['names'] == ['focus', 'observe', 'readback', 'type'], 'unexpected available tools')
            check(row['stall_only'] == (group != 'solo'), 'unexpected planner exposure')
            check(row['requests'] <= 1 and row['triggered'] in ('', 'no_progress', 'loop'), 'unexpected consultation')
    check(len(hashes) == 1, 'audio changed between trials')
    check(len({r['action_only'] for r in rows}) == 1, 'mixed protocols')
    w = csv.DictWriter(sys.stdout, list(rows[0]), lineterminator='\n')
    w.writeheader()
    w.writerows(rows)
    for model in models:
        subset = [r for r in rows if r['group'] == model]
        print(model, len(subset), {k: sum(r[k] for r in subset) for k in
              ('first', 'final', 'requests', 'submitted', 'writes', 'receipt', 'frames', 'accepted')},
              'median episode ms', statistics.median(r['episode_ms'] for r in subset), file=sys.stderr)


if __name__ == '__main__':
    main()
