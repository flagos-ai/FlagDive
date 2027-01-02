"""Sanitized counters from the private pinned vLLM lab. No model inputs."""
import csv
import re
import sys
from pathlib import Path


def audit(path):
    lines=Path(path).read_text(errors='replace').splitlines()
    args,=[x.split('non-default args: ',1)[-1] for x in lines if 'non-default args: ' in x]
    if "'enable_prefix_caching': True" not in args or "'tensor_parallel_size': 2" not in args:
        raise ValueError('Unexpected serving configuration')
    base=re.sub(r"'mm_processor_cache_gb': 0(?:\.0)?, ", '', args)
    if "'mm_processor_cache_gb'" in base:
        raise ValueError('Unexpected multimodal cache profile')
    calls=[i for i,l in enumerate(lines) if 'POST /v1/chat/completions HTTP/1.1"' in l]
    if not calls:
        raise ValueError('No requests')
    good=sum('HTTP/1.1" 200' in lines[i] for i in calls)
    fail=sum('HTTP/1.1" 500' in lines[i] for i in calls)
    warn=linked=0
    for i,line in enumerate(lines):
        if 'Multi-modal cache miss for request' not in line:
            continue
        warn+=1
        rid=re.search(r'for request (chatcmpl-[a-f0-9]+)-',line)
        end=next((j for j in calls if j>i),None)
        if rid and end and 'HTTP/1.1" 500' in lines[end] and any(
            rid[1]+' failed with an internal error' in x for x in lines[i+1:end]):
            linked+=1
    # The HTTP status line has no request ID. This is log adjacency,
    # not an assertion that a request ID appeared on the access line.
    return base,dict(profile='default' if base==args else 'off',completions=len(calls),
        ok=good,http500=fail,other=len(calls)-good-fail,drift=warn,adjacent=linked)


if __name__=='__main__':
    prev,first=audit(sys.argv[1])
    cur,second=audit(sys.argv[2])
    if prev!=cur or (first['profile'],second['profile'])!=('default','off'):
        raise ValueError('Additional startup argument changed')
    out=csv.DictWriter(sys.stdout,first.keys(),lineterminator='\n')
    out.writeheader()
    out.writerows([first,second])
