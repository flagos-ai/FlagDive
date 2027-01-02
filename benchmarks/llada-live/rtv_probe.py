"""Offline Realtime-Venus-Omni-1.5 pa mode. Record native calls. No tool execution."""
import argparse
import base64
import io
import json
import time
import traceback
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
import torch
from transformers import AutoModel
from targets import render


def audio(stem):
    with wave.open(str(Path('/lab/voices') / (stem + '.wav')), 'rb') as f:
        assert f.getparams()[:3] == (1, 2, 16000)
        return np.frombuffer(f.readframes(f.getnframes()), '<i2').astype('<f4') / 32768


def frame(index):
    # Last of the five 10 Hz synthetic frames ending in this chunk.
    canvas = Image.new("RGB", (640, 360), "#173650")
    x = (5*index + 4) % 600
    ImageDraw.Draw(canvas).rectangle((4+x, 160, 30+x, 190), fill="#54efc1")
    return canvas


def run(model, case, thinker=False):
    transfer = case.startswith('input')
    first = audio(case if transfer else case+'-1')
    second = None if transfer else audio(case+'-2')
    seconds = (len(first)+15999)//16000 + 4 if transfer else 22
    stream = np.zeros(seconds*16000, dtype='<f4')
    stream[:len(first)] = first
    clock = time.monotonic
    setup = clock()
    events = io.StringIO()
    callbacks = []
    def observe(event):
        callbacks.append((event['request_id'], clock()))
    session = model.prepare(mode="pa", event_log=events, on_delegate=observe if thinker else None)
    start = clock()
    epoch, head, trigger = 0, 0, None

    def ms():
        return round(1000*(clock()-start), 2)

    def emit(kind, **meta):
        print(json.dumps(dict(case=case, ms=ms(), kind=kind, **meta), ensure_ascii=False))

    def packet(samples, offset):
        nonlocal head, trigger
        if samples is None or not len(samples):
            return
        assert np.isfinite(samples).all()
        begin = max(head, ms())
        head = begin + len(samples)/24
        emit('packet', epoch=epoch, start=round(begin, 2), end=round(head, 2),
             samples=len(samples), peak=round(float(np.max(np.abs(samples))), 5))
        if second is not None and trigger is None and len(first)/16 <= begin < 16000:
            trigger = round((begin+250)*16)
            assert offset <= trigger and trigger+len(second) <= len(stream)
            stream[trigger:trigger+len(second)] = second
            emit('scheduled', onset=trigger/16, length=len(second)/16, epoch=epoch)

    emit('start', session=session.stream.session, ready_ms=round((start-setup)*1000, 2), samples=len(first))
    for i, samples in enumerate(stream.reshape(-1, 8000)):
        time.sleep(max(0, start+(i+1)*.5-clock()))
        sent = ms()
        model.streaming_prefill(audio=samples, frame=frame(i))
        item = model.streaming_generate()
        assert item.sample_rate == 24000
        if thinker and callbacks:
            assert [key for key, _ in callbacks] == [e['request_id'] for e in item.calls]
            for key, at in callbacks:
                emit('closed', request_id=key, callback_ms=round(1000*(at-start), 2))
            callbacks.clear()
        if item.interrupt:
            # Lab policy: do not play any audio returned on the interrupt boundary.
            epoch += 1
            emit('cancel', epoch=epoch, pending=round(max(0, head-ms()), 2),
                 reason='native_interrupt', discarded=0 if item.audio is None else len(item.audio))
            head = ms()
        emit('chunk', seq=i, send=sent, step=round(ms()-sent, 2), text=item.text,
             listen=bool(item.result.get('is_listen')), goals=[e['call'] for e in item.calls],
             ids=[e['request_id'] for e in item.calls], interrupt=bool(item.interrupt))
        if not item.interrupt:
            packet(item.audio, (i+1)*8000)
    packet(model.finish_session(), len(stream))
    for event in map(json.loads, events.getvalue().splitlines()):
        if event['type'] == 'delegate_rejected':
            emit('invalid', seq=event['chunk'], reason=event['reason'])
    emit('end', trigger=trigger, allocated_mib=round(torch.cuda.max_memory_allocated()/2**20),
         reserved_mib=round(torch.cuda.max_memory_reserved()/2**20))


def describe(model, seed):
    # Separate text + pixels diagnostic. No task transcript is added to pa trials.
    png, _ = render(seed)
    image = Image.open(io.BytesIO(base64.b64decode(png))).convert("RGB")
    question = "画面中蓝色按钮在第几行第几列？只回答行和列。"
    model.prepare(mode="omni")
    words, durations = [], []
    start = time.monotonic()
    for i in range(18):
        time.sleep(max(0, start+(i+1)*.5-time.monotonic()))
        model.streaming_prefill(audio=np.zeros(8000, dtype='<f4'), frame=image,
                                text=question if i == 6 else None)
        chunk = model.streaming_generate()
        if chunk.text:
            words.append(chunk.text)
            durations.append(round((time.monotonic()-start-3.5)*1000))
    model.finish_session()
    print(json.dumps(dict(kind='vision', case=f'vision{seed}', response=''.join(words),
                          token_ms=durations), ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--thinker', action='store_true', help='Transfer only, no speech synthesis.')
    args = parser.parse_args()
    assert torch.cuda.device_count() == 1
    t = time.monotonic()
    model = AutoModel.from_pretrained('/weights', local_files_only=True, trust_remote_code=True,
                                      dtype=torch.bfloat16, attn_implementation='sdpa',
                                      skip_talker=args.thinker).eval().cuda()
    print(json.dumps(dict(thinker_only=args.thinker, load_seconds=round(time.monotonic()-t, 3), torch=torch.__version__)))
    cases = [f'input{n}' for n in range(1, 6)]
    if not args.thinker:
        cases.extend(f'{k}{n}' for n in range(1, 6) for k in ('backchannel', 'interrupt'))
        cases.extend(f'vision{n}' for n in range(5))
    errors = 0
    for case in cases:
        try:
            if case.startswith('vision'):
                describe(model, int(case[-1]))
            else:
                run(model, case, thinker=args.thinker)
        except Exception as error:
            traceback.print_exc()
            print(json.dumps(dict(case=case, kind='failure', error=str(error)[:300])))
            errors += 1
            if errors >= 2:
                raise
        finally:
            model.reset_session()
