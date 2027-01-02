"""Retire just this lab's container on new allocations, contention or lease expiry."""
import os
import re
import subprocess
import sys
import time

from gpu_guard import rows, unreserved


def monitor(namespace, cid, slots, duration=1800, role="omni"):
    if not (re.fullmatch(r'fd-live-[a-z0-9-]+', namespace) and re.fullmatch('[a-f0-9]{64}', cid)):
        raise ValueError('Expected a private namespace and full container ID')
    if role not in ('omni', 'live', 'venus', 'rtv') or len(slots) != (1 if role in ('live', 'rtv') else 2):
        raise ValueError('Unexpected role or device count')
    ctl = ['nerdctl', '-n', namespace]
    name = subprocess.check_output(ctl + ['inspect', '--format', '{{.Id}}', namespace + '-' + role],
                                   text=True, timeout=8).strip()
    if name != cid:
        raise ValueError('Not the expected lab container')
    until = time.monotonic() + duration
    try:
        while time.monotonic() < until:
            devices = {uuid for index, uuid in rows('index,uuid') if index in slots}
            if len(devices) != len(slots) or not devices <= unreserved():
                print('Reservation changed')
                break
            gpu_users = {pid for uuid, pid in rows('gpu_uuid,pid', 'compute-apps') if uuid in devices}
            own = subprocess.check_output(ctl + ['top', cid, '-o', 'pid'], text=True, timeout=8).split()
            if len(own) <= 1:
                print('Container stopped or no visible PIDs')
                break
            if not gpu_users <= set(own):
                print('GPU contention')
                break
            time.sleep(5)
        else:
            print('Lab lease expired')
    finally:
        subprocess.run(ctl + ['stop', '-t', '5', cid], timeout=20)


if __name__ == '__main__':
    monitor(os.environ['nsp'], sys.argv[1], set(sys.argv[2].split(',')), role=sys.argv[3] if len(sys.argv) == 4 else 'omni')
