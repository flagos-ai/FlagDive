"""Offline tests. No network, GPU, kubelet or container engine needed."""
import hashlib
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from rtv_stats import summarize
import gpu_guard
import models
import monitor
from overlap_stats import measure


class Lab(unittest.TestCase):
    def test_allocations_and_processes(self):
        devices = ['reserved', 'busy', 'idle', 'hot', 'unknown']
        state = dict(Data=dict(RegisteredDevices={'nvidia.com/gpu': devices[:-1]},
                               PodDeviceEntries=[dict(ResourceName='nvidia.com/gpu',
                                                      DeviceIDs={'0': ['reserved']})]))
        readings = [[str(i), uid, 'H100', '0', '0' if uid != 'hot' else '80', 'Disabled']
                    for i, uid in enumerate(devices)]
        with patch.object(Path, 'read_text', return_value=json.dumps(state)), \
                patch.object(gpu_guard, 'rows', side_effect=[[['busy', '122']], readings]):
            self.assertEqual(gpu_guard.available(), {2: 'idle'})
        state['Data']['PodDeviceEntries'][0]['DeviceIDs'] = ['unknown']
        with patch.object(Path, 'read_text', return_value=json.dumps(state)):
            with self.assertRaises(RuntimeError):
                gpu_guard.unreserved()

    def test_monitor_only_stops_exact_identity(self):
        cid = '1' * 64
        with patch.object(monitor.subprocess, 'check_output', return_value='2'*64), \
                patch.object(monitor.subprocess, 'run') as stop:
            with self.assertRaises(ValueError):
                monitor.monitor('fd-live-test', cid, {'0'}, role='live')
            stop.assert_not_called()

    def test_new_gpu_user(self):
        cid = '3' * 64
        with patch.object(monitor, 'rows', side_effect=[[['2', 'idle']], [['idle', '346']]]), \
                patch.object(monitor, 'unreserved', return_value={'idle'}), \
                patch.object(monitor.subprocess, 'check_output', side_effect=[cid, 'PID 113']), \
                patch.object(monitor.subprocess, 'run') as stop:
            monitor.monitor('fd-live-test', cid, {'2'}, role='rtv')
            stop.assert_called_once_with(['nerdctl', '-n', 'fd-live-test', 'stop', '-t', '5', cid], timeout=20)

    def test_overlap_requires_active_playback(self):
        case = 'interrupt1'
        def row(kind, **meta):
            return dict(case=case, kind=kind, **meta)
        steps = [row('chunk', goals=[]) for _ in range(55)]
        events = steps + [row('packet', ms=0, epoch=1, start=0, end=260),
                          row('scheduled', onset=250, epoch=1),
                          row('cancel', ms=255, epoch=2, reason='model_listen', pending=5),
                          row('end')]
        self.assertEqual(measure(events)[1]['status'], 'active-clear')
        self.assertEqual(measure(events)[1]['clear_ms'], 5)
        events[-2]['pending'] = 0
        self.assertEqual(measure(events)[1]['status'], 'idle-clear')
        events[-4]['end'] = 230
        self.assertEqual(measure(events)[1]['status'], 'missed-overlap')
        self.assertEqual(measure(events[:-1])[1]['status'], 'incomplete')
        self.assertEqual(measure(steps+[row('end')])[1]['status'], 'no-trigger')

    def test_rtv_excludes_early_or_missing_frames(self):
        def event(kind, **fields):
            return dict(kind=kind, case='input1', **fields)
        steps = [event('chunk', seq=i, send=500*(i+1), step=100, goals=[], ms=500*(i+1)+100)
                 for i in range(10)]
        steps[5]['goals'] = ['proposal']
        data = [event('start', samples=16000), *steps, event('end')]
        row = next(summarize(data))
        self.assertEqual(row['status'], 'complete')
        self.assertEqual(row['call_minus_wav'], 2100)
        self.assertIsNone(row['first_pcm_ms'])
        self.assertEqual(next(summarize(data[:-1]))['status'], 'incomplete')
        steps[4]['send'] -= 10
        self.assertEqual(next(summarize(data))['status'], 'incomplete')

    def test_public_snapshot(self):
        path = Path(__file__).with_name('checkpoints.json')
        artifacts = json.loads(path.read_text())
        self.assertEqual(len(artifacts), 214)
        omni = json.loads(path.with_name('realtime-checkpoint.json').read_text())
        self.assertEqual(len(omni), 85)
        self.assertEqual(sum(x[0] for x in omni.values()), 20882605971)
        artifacts.update(omni)
        for key, (size, digest, ms, hf) in artifacts.items():
            owner, name, sub = key.split('/', 2)
            self.assertEqual(owner, 'inclusionAI')
            self.assertEqual(hf, models.REVISIONS[name])
            self.assertRegex(ms, '^[0-9a-f]{40}$')
            self.assertNotIn('..', Path(sub).parts)
            self.assertGreaterEqual(size, 0)
            if sub.endswith('.safetensors'):
                self.assertRegex(digest, '^[0-9a-f]{64}$')
        data = path.read_bytes()
        size = len(data)
        self.assertTrue(models.valid(path, size, hashlib.sha256(data).hexdigest()))
        self.assertTrue(models.valid(path, size, hashlib.sha1(f'blob {size}\0'.encode()+data).hexdigest()))
        self.assertFalse(models.valid(path, size, '0'*64))


if __name__ == '__main__':
    unittest.main()
