"""Drive the upstream native Live socket and its unmodified Bridge, without an executor."""
import json
from pathlib import Path
import sys
import time
import wave

import numpy as np
from websockets.sync.client import connect

sys.path.insert(0, '/lab/livehf/examples/agent_venus')
from bridge import Bridge


def probe(index, path):
    with wave.open(str(path), 'rb') as audio:
        assert audio.getparams()[:3] == (1, 2, 16000)
        count = audio.getnframes()
        assert 0 < count < 15 * 16000
        pcm = np.frombuffer(audio.readframes(count), dtype='<i2').astype('<f4') / 32768
    bridge = Bridge()
    with connect('ws://127.0.0.1:18777', proxy=None, open_timeout=10, close_timeout=5) as socket:
        handshake = time.monotonic()
        socket.send(json.dumps({'type': 'start'}))
        ready = json.loads(socket.recv(timeout=30))
        assert ready['type'] == 'ready' and ready['chunk_ms'] == 400 and ready['sample_rate'] == 16000
        start = time.monotonic()
        def ms():
            return round((time.monotonic() - start) * 1000)
        print(json.dumps(dict(case=index, ready_ms=round((start-handshake)*1000), samples=count)))
        total = (count + 15999) // 16000 + 4
        # Round the shared test duration up to a full native chunk.
        frames = np.pad(pcm, (0, ((total*16000 + 6399)//6400)*6400-count)).reshape(-1, 6400)
        errors = 0
        for i, samples in enumerate(frames):
            # A chunk becomes available after its last sample, never before.
            time.sleep(max(0, start + (i + 1)*0.4 - time.monotonic()))
            sent = ms()
            socket.send(samples.tobytes())
            event = json.loads(socket.recv(timeout=30))
            received = ms()
            if event.get('type') == 'error':
                raise RuntimeError(str(event.get('message'))[:200])
            req = bridge.receive(event)
            errors += bool(event.get('protocol_errors'))
            print(json.dumps(dict(i=i, seq=event['seq'], state=event['state'], step_ms=event.get('step_ms'),
                                  send_ms=sent, receive_ms=received, goals=req.goals if req else [],
                                  delegations=event.get('delegations', []),
                                  protocol_errors=event.get('protocol_errors', [])),
                             ensure_ascii=False))
        socket.send(json.dumps({'type': 'end'}))
        print(json.dumps(dict(end=index, chunks=len(frames), errors=errors, duration_ms=ms())))


if __name__ == '__main__':
    for n in range(1, 6):
        try:
            probe(n, Path('/lab/voices') / f'input{n}.wav')
        except Exception as exc:
            print(json.dumps(dict(failed=n, error=str(exc)[:240])))
            continue
