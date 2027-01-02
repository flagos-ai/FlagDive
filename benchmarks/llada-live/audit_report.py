"""Offline, independent inspection of closed non-spoken XML and client events."""
import csv
import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET


def classify(raw, index, name):
    try:
        tree = ET.fromstring('<root>' + raw + '</root>')
    except ET.ParseError:
        return 'unreadable'
    functions = list(tree.iter('function'))
    if index >= len(functions) or functions[index].get('name') != name:
        return 'unaligned'
    fn = functions[index]
    direct = fn.findall("./param[@name='text']")
    bare = fn.findall("./text")
    if bare:
        if direct or len(bare) != 1:
            return 'duplicate'
        return 'bare' if not bare[0].attrib and not len(bare[0]) and (bare[0].text or '').strip() else 'invalid'
    if len(direct) > 1:
        return 'duplicate'
    if direct:
        return 'present' if ''.join(direct[0].itertext()).strip() else 'empty'
    if fn.find(".//param[@name='text']") is not None:
        return 'nested'
    return 'absent'


def summary(blocks, trials):
    calls = {e['id']: e['event'] for _, t in trials for e in t['events']
             if e['event'] in ('tool_call', 'tool.retired')}
    for number, block in enumerate(blocks, 1):
        for offset, (name, args) in enumerate(block['parsed'] or [('', {})]):
            key = f"{block['session']}-fc-call-{block['first'] + offset}"
            yield dict(wrapper=number, ordinal=offset+1, tool=name,
                       xml_text=classify(block['raw'], offset, name) if name else 'unparsed',
                       alias=int(block.get('alias', False)), parsed_text=int('text' in args),
                       delivery=calls.get(key, 'unmatched') if name else 'unparsed')


def report(blocks, trials):
    by_id = {}
    for block in blocks:
        for offset, (name, args) in enumerate(block['parsed']):
            key = f"{block['session']}-fc-call-{block['first'] + offset}"
            if key in by_id:
                raise ValueError('reused server id')
            by_id[key] = (name, args, classify(block['raw'], offset, name))
    seen, retired = set(), set()
    for path, trial in trials:
        events = trial['events']
        retired.update(e['id'] for e in events if e['event'] == 'tool.retired')
        calls = [e for e in events if e['event'] == 'tool_call']
        for i, call in enumerate(calls):
            key = call['id']
            if key in seen:
                raise ValueError('duplicate client id')
            seen.add(key)
            name, args, raw = by_id.get(key, ('', {}, 'missing'))
            yield dict(trial=path, ordinal=i+1, tool=call['name'], xml_text=raw,
                       parser_text=int('text' in args), client_text=int('text' in call['args']),
                       identical=int(name == call['name'] and args == call['args']),
                       applied=int(any(e.get('id') == key and e['event'] == 'tool.applied'
                                       for e in events)))
    print(f"{len(blocks)} wrappers, {sum(not b['parsed'] for b in blocks)} unparsed, "
          f"{len(by_id)} server, {len(seen)} client, {len(retired & by_id.keys())} retired, "
          f"{len(by_id.keys()-seen-retired)} unmatched server",
          file=sys.stderr)


if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('--wrappers', type=Path)
    ap.add_argument('raw', type=Path)
    ap.add_argument('trials', nargs='+', type=Path)
    opts = ap.parse_args()
    blocks = [json.loads(s) for s in opts.raw.read_text().splitlines()]
    trials = [(Path(p).stem, json.loads(Path(p).read_text())) for p in opts.trials]
    rows = list(report(blocks, trials))
    if opts.wrappers:
        table = list(summary(blocks, trials))
        with opts.wrappers.open('x') as fh:
            writer = csv.DictWriter(fh, list(table[0]), lineterminator='\n')
            writer.writeheader()
            writer.writerows(table)
    writer = csv.DictWriter(sys.stdout, list(rows[0]), lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
