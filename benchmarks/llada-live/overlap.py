"""Official speech endpoint with a software clock and prerecorded speech only."""
import asyncio
import base64
from contextlib import suppress
import json
from pathlib import Path
import time
import wave

import numpy as np
from websockets.asyncio.client import connect

URL = 'ws://127.0.0.1:18884/api/conversation'


def audio(case, turn):
    with wave.open(str(Path('/lab/voices') / f'{case}-{turn}.wav'), 'rb') as f:
        assert f.getparams()[:3] == (1, 2, 16000)
        return np.frombuffer(f.readframes(f.getnframes()), dtype='<i2').astype('<f4') / 32768


async def run(case):
    first, second = audio(case, 1), audio(case, 2)
    stream = np.zeros(22 * 16000, dtype='<f4')
    stream[:len(first)] = first
    async with connect(URL, origin='http://127.0.0.1:18884', proxy=None, close_timeout=3) as ws:
        await ws.send(json.dumps(dict(type='start', chunk_ms=400, delegation_mode='preview')))
        ready = json.loads(await asyncio.wait_for(ws.recv(), 20))
        assert ready['type'] == 'ready' and ready['preview_only'] is True
        started = time.monotonic()

        def ms():
            return (time.monotonic()-started)*1000

        def event(kind, **data):
            print(json.dumps(dict(case=case, ms=round(ms(), 2), kind=kind, **data), ensure_ascii=False))

        # Each completed sample is acknowledged on the simulated playback clock.
        # Never claim this as a physical speaker or microphone result.
        epoch = 0
        head = 0
        ack_tasks = set()
        trigger = None
        last_sent = 0
        chunks = 0
        packets = 0

        async def played(p, deadline):
            await asyncio.sleep(max(0, (deadline-ms())/1000))
            if p['epoch'] == epoch:
                await ws.send(json.dumps(dict(type='playback', speech_id=p['speech_id'],
                                              epoch=epoch, played_samples=p['audio_samples_end'])))

        async def receive():
            nonlocal epoch, head, trigger, chunks, packets
            async for raw in ws:
                data = json.loads(raw)
                kind = data['type']
                if kind == 'error':
                    raise ValueError(str(data.get('message'))[:160])
                if kind == 'audio_packet':
                    p = data['packet']
                    if p['type'] != 'audio':
                        continue
                    decoded = np.frombuffer(base64.b64decode(p['pcm_f32_base64'], validate=True), '<f4')
                    assert p['sample_rate'] == 24000 and len(decoded) == p['samples'] and np.isfinite(decoded).all()
                    if p['epoch'] < epoch:
                        event('late_audio')
                        continue
                    assert p['epoch'] == epoch
                    packets += 1
                    begin = max(head, ms())
                    head = begin + len(decoded)/24
                    event('packet', epoch=epoch, start=round(begin, 2), end=round(head, 2))
                    ack = asyncio.create_task(played(p, head))
                    ack_tasks.add(ack)
                    ack.add_done_callback(ack_tasks.discard)
                    if trigger is None and begin >= len(first)/16 and begin < 16000:
                        trigger = round((begin+250)*16)
                        assert last_sent <= trigger and trigger+len(second) <= len(stream)
                        stream[trigger:trigger+len(second)] = second
                        event('scheduled', onset=trigger/16, length=len(second)/16, epoch=epoch)
                elif kind == 'cancel_audio':
                    event('cancel', reason=data['reason'], epoch=data['epoch'], pending=round(max(0, head-ms()), 2))
                    epoch, head = data['epoch'], ms()
                elif kind == 'chunk':
                    assert data['seq'] == chunks
                    chunks += 1
                    event('chunk', state=data['state'], goals=data['delegations'], latency=data['latency_ms'])
                elif kind in ('speech_started', 'speech_finished'):
                    event(kind, epoch=data['epoch'])

        task = asyncio.create_task(receive())
        event('start', samples=len(first))
        try:
            for offset in range(0, len(stream), 6400):
                await asyncio.sleep(max(0, (offset+6400)/16000 - (time.monotonic()-started)))
                if task.done():
                    await task
                    raise RuntimeError('Early close')
                last_sent = offset + 6400
                await ws.send(stream[offset:last_sent].tobytes())
            await asyncio.sleep(.5)
            await ws.send(json.dumps({'type': 'stop'}))
            await asyncio.wait_for(task, 5)
            event('end', trigger=trigger, chunks=chunks, packets=packets)
        finally:
            for ack in ack_tasks:
                ack.cancel()
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task


async def main():
    failures = 0
    for n in range(1, 6):
        for kind in ('backchannel', 'interrupt'):
            case = f'{kind}{n}'
            try:
                await asyncio.wait_for(run(case), timeout=48)
            except Exception as e:
                print(json.dumps(dict(case=case, kind='failure', error=repr(e)[:220])))
                failures += 1
                if failures >= 2:
                    return


if __name__ == '__main__':
    asyncio.run(main())
