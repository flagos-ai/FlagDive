"""Last pre-dispatch checks inside the synthetic X11 worker."""
import json
import sys
import time


def clock():
    return time.monotonic_ns() // 1_000_000


def command(op, edges, stage, invoke, emit, read=None, now=clock):
    """Ask the owner of the current Pi dispatch for a fresh one-shot grant."""
    if not op.get('guard'):
        invoke()
        return True
    start = now()
    emit(seq=op['seq'], stage=stage)
    packet = json.loads((read or sys.stdin.readline)())
    before = now()
    if (packet != dict(seq=op['seq'], stage=stage, granted=True)
            or packet.get('granted') is not True or before - start > 75):
        edges[stage + '_denied'] = before
        return False
    edges[stage + '_submit'] = before
    invoke()
    edges[stage + '_return'] = now()
    return True


def await_match(read, expected, wait=time.sleep):
    """Bounded read-only checks. A timeout must never resend a key."""
    for _ in range(30):
        if read() == expected:
            return
        wait(.01)
    raise RuntimeError('Missing editor readiness signal')
