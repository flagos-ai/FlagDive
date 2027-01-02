"""Collect trial observations without ever exporting a judge into the lab."""
import json
from pathlib import Path
import re
import sys

# dbus-run-session merges the two dconf activation notices into stdout.
# Reject other non-JSON lines. Keep the raw file unchanged.
notice = re.compile(r"dbus-daemon\[\d+\]: \[session uid=\d+ pid=\d+\] "
                    r"(?:Activating service name='ca.desrt.dconf' requested by .+"
                    r"|Successfully activated service 'ca.desrt.dconf')")

for trial in sys.argv[1:]:
    binding = re.fullmatch(r'[a-z0-9-]+-([abcd])([1-5])', trial)
    multi = re.fullmatch(r'(?:test|pilot2?)-([abijkl])-(cancel|pause|revise|backchannel|interrupt)-0([1-5])', trial)
    turns = re.fullmatch(r'(?:(?:duet(?:-(?:stock|literal|quote|positions|indexed|warm|drain)(?:-stop|-other)?|-stop|-base|-(?:initial|fast|fresh)(?:-stop)?)?|saved-(?:serial|parallel|lead|late|stop|variant|aside|clarify|guard|state|speaker-(?:yes|no))|listen-resume|listen-drain|(?:guard-)?(?:listen|voice)-proof|typed|recover|ready|checkpoint|serial|split|pilot|scope|(?:guard-)?(?:clock|context|native|aligned))-)?(cancel|revise|pause|backchannel|interrupt)-0([1-5])', trial)
    if not binding and not turns and not multi:
        raise ValueError(trial)
    folder = Path(trial)
    events = [json.loads(line) for line in (folder/'events.jsonl').read_text().splitlines()
              if not notice.fullmatch(line)]
    print(json.dumps(dict(arm='turn-'+multi[1].upper() if multi else binding[1].upper() if binding else 'rows',
                          index=int(multi[3] if multi else (binding or turns)[2]), events=events,
                          **({'task': multi[2], 'pilot': trial.startswith('pilot')} if multi else {'task': turns[1]} if turns else {}),
                          document=(folder/'Note.txt').read_bytes().decode('utf-8') if (folder/'Note.txt').exists() else None,
                          status=int((folder/'status').read_text()) if (folder/'status').exists() else None),
                     ensure_ascii=False))
