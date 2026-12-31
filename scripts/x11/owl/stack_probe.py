"""Replay isolated static stimuli into a local Realtime forward. Never dispatch."""
import argparse
import asyncio
import base64
import io
import json
from pathlib import Path
import subprocess
import time
import wave

from PIL import Image, ImageDraw
from websockets.asyncio.client import connect


def session_config():
    root = Path(__file__).resolve().parents[3]
    return json.loads(subprocess.check_output(['node', '-e', """
const tools=require('./FlagDive/plugins/computer/x11.cjs').tools().map(t=>({
  ...t, type:'function', parameters:{type:'object',properties:t.parameters.properties,required:t.parameters.required}
}));
const session={type:'realtime',sglang:{stack_frames:10},tools};
require('./FlagDive/solo/omni.cjs').configureOmni(session);
console.log(JSON.stringify(session));
"""], cwd=root))


def stimuli(paths):
    if paths:
        for path in paths:
            with Image.open(path) as image:
                yield path.parent.name, image.convert('RGB').resize((980, 752), Image.Resampling.BILINEAR)
        return
    for x, y in [(250, 250), (750, 750), (250, 750), (750, 250), (500, 500), (400, 600)]:
        im = Image.new('RGB', (980, 752), '#eaeaea')
        p, q = round(x * 979 / 1000), round(y * 751 / 1000)
        ImageDraw.Draw(im).ellipse([p-30, q-30, p+30, q+30], fill='red')
        yield [x, y], im


async def probe(stimulus, image, pcm, config, stack):
    buf = io.BytesIO()
    image.save(buf, 'JPEG', quality=89, subsampling=0)
    encoded = base64.b64encode(buf.getvalue()).decode()
    config['sglang']['stack_frames'] = stack
    async with connect('ws://127.0.0.1:51278/v1/realtime?model=MiniCPM-o-5_5',
                       open_timeout=15, proxy=None, compression=None) as ws:
        async def send(**event):
            event.setdefault('event_id', 'e' + str(time.monotonic_ns()))
            await ws.send(json.dumps(event, ensure_ascii=False))

        if json.loads(await ws.recv())['type'] != 'session.created':
            raise RuntimeError('Missing session')
        await send(type='session.update', session=config, event_id='cfg-1')
        update = json.loads(await ws.recv())
        if update['type'] != 'session.updated':
            raise RuntimeError('Rejected configuration')
        accepted = 0
        first = None
        for unit in range(15):
            for slot in range(10):
                index = unit * 10 + slot
                if not slot or stack == 10:
                    await send(type='sglang.input_image.append', event_id=f'frame-{index}',
                               image=encoded, sglang={'t_ms': index * 100})
                audio = base64.b64encode(pcm[index*3200:(index+1)*3200]).decode()
                await send(type='input_audio_buffer.append', audio=audio,
                           sglang={'seq': index, 't_start_ms': index * 100})
            while True:
                event = json.loads(await ws.recv())
                kind = event['type']
                if kind == 'sglang.input_image.accepted':
                    accepted += 1
                if kind == 'response.function_call_arguments.done' and first is None:
                    first = [event['name'], event['arguments']]
                if kind == 'error':
                    raise RuntimeError(event['error'].get('code'))
                if kind == 'sglang.unit.done':
                    break
            if first:
                break
        await send(type='sglang.input_audio.end')
        async for msg in ws:
            kind = json.loads(msg)['type']
            if kind == 'sglang.input_image.accepted':
                accepted += 1
            if kind == 'sglang.input_audio.drained':
                await send(type='session.close')
            if kind == 'session.closed':
                break
        print(json.dumps(dict(stimulus=stimulus, stack=stack, first=first, unit=unit, accepted=accepted,
                              sent=(unit+1)*stack)), flush=True)


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('wav', type=Path)
    parser.add_argument('images', type=Path, nargs='*')
    args = parser.parse_args()
    config = session_config()
    with wave.open(str(args.wav), 'rb') as wav:
        if wav.getparams()[:3] != (1, 2, 16000) or wav.getnframes() > 13*16000:
            raise ValueError('Expected a short 16 kHz mono PCM16 command')
        pcm = (bytes(48000) + wav.readframes(wav.getnframes())).ljust(15*32000, b'\0')
    for index, (label, image) in enumerate(stimuli(args.images)):
        for stack in ((10, 1) if index % 2 else (1, 10)):
            await asyncio.wait_for(probe(label, image, pcm, config, stack), 50)


if __name__ == '__main__':
    asyncio.run(main())
