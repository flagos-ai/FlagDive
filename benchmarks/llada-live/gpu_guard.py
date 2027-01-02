"""Check scheduling state and two occupancy snapshots before starting the lab."""
import csv
import json
from pathlib import Path
import subprocess
import time
import sys


def rows(fields, table='gpu'):
    args = ['nvidia-smi', '--query-' + table + '=' + fields, '--format=csv,noheader,nounits']
    text = subprocess.check_output(args, text=True, timeout=10)
    return [[item.strip() for item in row] for row in csv.reader(text.splitlines()) if row]


def unreserved():
    data = json.loads(Path('/var/lib/kubelet/device-plugins/kubelet_internal_checkpoint').read_text())['Data']
    registered = set(data['RegisteredDevices']['nvidia.com/gpu'])
    busy = set()
    for entry in data['PodDeviceEntries'] or []:
        if 'gpu' not in entry['ResourceName'].lower():
            continue
        devices = entry['DeviceIDs']
        if isinstance(devices, dict):
            devices = [item for items in devices.values() for item in items]
        if not devices or not set(devices) <= registered:
            raise RuntimeError('Cannot reconcile GPU reservations')
        busy.update(devices)
    return registered - busy


def available():
    eligible = unreserved() - {row[0] for row in rows('gpu_uuid,pid', 'compute-apps')}
    free = {}
    for i, uuid, name, used, util, mig in rows('index,uuid,name,memory.used,utilization.gpu,mig.mode.current'):
        if uuid in eligible and 'H100' in name and mig == 'Disabled' and int(used) < 100 and int(util) < 5:
            free[int(i)] = uuid
    return free


if __name__ == '__main__':
    candidates = len(sys.argv) == 2 and sys.argv[1] == '--candidates'
    count = 1 if candidates else int(sys.argv[1]) if len(sys.argv) == 2 else 2
    if count not in (1, 2):
        raise SystemExit('Expected one or two devices')
    before = available()
    time.sleep(5)
    after = available()
    free = sorted(i for i in before if before[i] == after.get(i))
    if len(free) < count:
        raise SystemExit('Too few idle devices')
    print(','.join(str(i) for i in (free if candidates else free[:count])))
