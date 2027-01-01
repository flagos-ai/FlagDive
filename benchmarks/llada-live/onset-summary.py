"""Public paired control summary. Use the complete projected matrix only."""
import csv
from collections import Counter
from pathlib import Path

for stem in ('onset','settle','calendar'):
    rows = list(csv.DictReader(Path(__file__).with_name(stem+'.csv').read_text().splitlines()))
    profiles = list(dict.fromkeys(r['mode'] for r in rows))
    if len(rows)!=216 or len(profiles)!=6:
        raise ValueError('Incomplete sweep')
    print(stem,'peak MiB',max(int(r['peak_mib']) for r in rows))
    for mode in profiles:
        speech = [x for x in rows if x['mode']==mode and x['kind']!='silence']
        silent = [x for x in rows if x['mode']==mode and x['kind']=='silence']
        if [int(x['key']) for x in speech]!=list(range(27)) or len(set(x['quiet'] for x in silent))!=len(silent) or len(silent)!=9:
            raise ValueError('Unpaired inputs')
        print(mode,dict(Counter(x['status'] for x in speech)),
              'literal',sum(int(r['exact']) for r in speech),
              'status echo',sum(int(r['status_echo']) for r in speech),
              'silent',dict(Counter(x['status'] for x in silent)))
    if stem=='calendar':
        for a,b in [('tail-1','repeat-1'),('tail-2','repeat-2'),('tail-1','tail-2'),('opening-1','opening-2')]:
            groups = [[x for x in rows if x['mode']==p and x['kind']!='silence'] for p in (a,b)]
            stamps = [{x['stamp'] for x in group} for group in groups]
            if any(len(s)!=1 for s in stamps) or (stamps[0]==stamps[1])!=(a[-1]==b[-1]):
                raise ValueError('Inconsistent prompts')
            def changed(fields):
                return sum(any(x[k]!=y[k] for k in fields) for x,y in zip(*groups))
            print(a,b,'changed status',changed(['status']),'status or label',
                  changed(['status','digest']),'including timing',changed(['status','digest','seq','tail']))
