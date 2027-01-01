"""Collect trial observations without ever exporting a judge into the lab."""
import json
from pathlib import Path
import re
import sys

for trial in sys.argv[1:]:
    binding = re.fullmatch(r'[a-z0-9-]+-([ab])([1-5])', trial)
    if not binding:
        raise ValueError(trial)
    folder = Path(trial)
    events = [json.loads(line) for line in (folder/'events.jsonl').read_text().splitlines()]
    print(json.dumps(dict(arm=binding[1].upper(), index=int(binding[2]), events=events,
                          document=(folder/'Note.txt').read_text() if (folder/'Note.txt').exists() else None,
                          status=int((folder/'status').read_text()) if (folder/'status').exists() else None),
                     ensure_ascii=False))
