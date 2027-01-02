"""A single Mandarin trial using upstream Web preview and the official Bridge."""
import asyncio
import hashlib
import json
import http.client
import os
import re
import socket
import sys
import time
import wave

import numpy as np
from websockets.asyncio.client import connect

sys.path.insert(0, '/lab/livehf/examples/agent_venus')
from bridge import Bridge


def emit(kind, **data):
    print(json.dumps(dict(kind=kind, **data), ensure_ascii=False), flush=True)


async def run(key):
    if not re.fullmatch(r'input[1-5]', key):
        raise ValueError('Unknown synthetic input')
    with wave.open('/lab/voices/' + key + '.wav', 'rb') as fh:
        if fh.getparams()[:3] != (1, 2, 16000):
            raise ValueError('Unexpected input format')
        raw = fh.readframes(fh.getnframes())
    samples = np.frombuffer(raw, dtype='<i2').astype('<f4') / 32768
    stream = np.zeros(88 * 6400, dtype='<f4')
    stream[:len(samples)] = samples
    bridge = Bridge()
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    def halt():
        loop.remove_reader(sys.stdin.fileno())
        stop.set()
    loop.add_reader(sys.stdin.fileno(), halt)
    # Match the Web client in examples/agent_venus/live_audio.py.
    profile = os.environ.get('LIVE_PROFILE', 'web')
    config = dict(type='start', chunk_ms=400, delegation_mode='preview')
    local = 'FD_VOICE_LINK' in os.environ
    if local:
        from live_socket import socket_path
        if profile != 'gui':
            raise ValueError('Private handoff uses the GUI preset')
        path = socket_path()
    if profile == 'gui':
        conn = http.client.HTTPConnection('127.0.0.1', 18884, timeout=5)
        try:
            if local:
                conn.sock = socket.socket(socket.AF_UNIX)
                conn.sock.settimeout(5)
                conn.sock.connect(path)
            conn.request('GET', '/api/status')
            response = conn.getresponse()
            if response.status != 200:
                raise ValueError('Missing server status')
            prompt = json.load(response)['system_prompt_presets']['gui']
        finally:
            conn.close()
        if hashlib.sha256(prompt.encode()).hexdigest() != '72a9bd878b850285e9b851066d33cb8b2ffe4d08bff6971f151ba85851cda5ee':
            raise ValueError('GUI preset drift')
        config['system_prompt'] = prompt
    elif profile != 'web':
        raise ValueError('Unknown profile')
    options = dict(unix=True, path=path) if local else {}
    async with connect('ws://127.0.0.1:18884/api/conversation', proxy=None,
                       origin='http://127.0.0.1:18884', close_timeout=3, **options) as ws:
        await ws.send(json.dumps(config))
        ready = json.loads(await asyncio.wait_for(ws.recv(), 25))
        if ready.get('type') != 'ready' or ready.get('preview_only') is not True:
            raise ValueError('Expected preview mode')
        if profile == 'gui' and ready['system_prompt']['source'] != 'custom':
            raise ValueError('GUI preset not active')
        start = time.monotonic()
        emit('start', profile=profile, samples=len(samples), sha=hashlib.sha256(raw).hexdigest(),
             config={k: ready[k] for k in ('type', 'sample_rate', 'chunk_ms', 'preview_only', 'delegation_mode')})

        def elapsed():
            return (time.monotonic() - start) * 1000

        seen = accepted = sent = packets = epoch = 0
        head = 0.
        timers = set()

        async def acknowledge(p, deadline):
            await asyncio.sleep(max(0, (deadline - elapsed()) / 1000))
            if p['epoch'] == epoch and not stop.is_set():
                await ws.send(json.dumps(dict(type='playback', epoch=epoch, speech_id=p['speech_id'],
                                              played_samples=p['audio_samples_end'])))

        async def receive():
            nonlocal seen, accepted, packets, epoch, head
            async for raw_event in ws:
                event = json.loads(raw_event)
                kind = event['type']
                if kind in ('error', 'input_skipped'):
                    raise ValueError(kind)
                if kind == 'accepted':
                    if event['seq'] != accepted:
                        raise ValueError('Acceptance gap')
                    accepted += 1
                elif kind == 'chunk':
                    if event['seq'] != seen:
                        raise ValueError('Chunk gap')
                    seen += 1
                    request = bridge.receive(event)
                    packet = {k: event[k] for k in ('seq', 'state', 'delegations', 'protocol_errors') if k in event}
                    emit('chunk', packet=packet, goals=request.goals if request else [], t=round(elapsed(), 2))
                elif kind == 'cancel_audio':
                    epoch, head = event['epoch'], elapsed()
                    emit('clear', epoch=epoch)
                elif kind == 'audio_packet':
                    p = event['packet']
                    if p['type'] != 'audio' or p['epoch'] < epoch:
                        continue
                    if p['epoch'] != epoch or p['sample_rate'] != 24000:
                        raise ValueError('Unexpected PCM metadata')
                    packets += 1
                    if packets == 1:
                        emit('first.audio', t=round(elapsed(), 2))
                    head = max(head, elapsed()) + p['samples'] / 24
                    timer = asyncio.create_task(acknowledge(p, head))
                    timers.add(timer)
                    timer.add_done_callback(timers.discard)
            if not stop.is_set():
                raise RuntimeError('Unexpected voice disconnect')

        reader = asyncio.create_task(receive())
        try:
            for i in range(len(stream) // 6400):
                await asyncio.sleep(max(0, ((i+1)*400 - elapsed()) / 1000))
                if reader.done():
                    await reader
                if stop.is_set() and sent >= (len(samples)+6399)//6400:
                    break
                await ws.send(stream[i*6400:(i+1)*6400].tobytes())
                sent += 1
            for _ in range(150):
                if seen == sent and accepted == sent:
                    break
                if reader.done():
                    await reader
                await asyncio.sleep(.02)
            stop.set()
            loop.remove_reader(sys.stdin.fileno())
            await ws.send(json.dumps(dict(type='stop')))
            await asyncio.wait_for(reader, 5)
            emit('drained', sent=sent, accepted=accepted, seen=seen, packets=packets)
        finally:
            loop.remove_reader(sys.stdin.fileno())
            reader.cancel()
            for task in timers:
                task.cancel()


if __name__ == '__main__':
    asyncio.run(run(sys.argv[1]))
