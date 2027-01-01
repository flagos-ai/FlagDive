"""One-turn localization diagnostic. Only synthetic pixels, no desktop or actions."""
import base64
import hashlib
import io
import json
from pathlib import Path
import random
import time
import urllib.error
import urllib.request

from PIL import Image, ImageDraw
from jsonschema import validate
from contract import FILES, load_contract

ROOT = Path(__file__).resolve().parent
MODEL = 'inclusionAI/Agent-Venus-35BA3B'


def render(seed):
    rng = random.Random(seed)
    canvas = Image.new('RGB', (960, 600), '#f5f5f5')
    draw = ImageDraw.Draw(canvas)
    selected = rng.randrange(6)
    shapes = []
    for i in range(6):
        x = 25 + (i % 3) * 320 + rng.randint(0, 90)
        y = 42 + (i // 3) * 300 + rng.randint(0, 120)
        box = (x, y, x + 164, y + 80)
        shapes.append(box)
        draw.rectangle(box, fill='#137bee' if i == selected else '#979797')
    data = io.BytesIO()
    canvas.save(data, 'PNG')
    return base64.b64encode(data.getvalue()).decode(), shapes[selected]


def probe(seed, prefix, task, tools):
    png, (x0, y0, x1, y1) = render(seed)
    goal = '请点击画面中的蓝色按钮。'
    inputs = [dict(type='text', text=goal), dict(type='image_url',
              image_url={'url': 'data:image/png;base64,' + png})]
    messages = [dict(role='system', content=prefix+task.format(user_task=goal)),
                dict(role='user', content=inputs)]
    payload = dict(model=MODEL, messages=messages, tools=tools, max_tokens=2048,
                   temperature=0, stream=False, chat_template_kwargs={'enable_thinking': False})
    request = urllib.request.Request('http://127.0.0.1:8000/v1/chat/completions',
                                     data=json.dumps(payload).encode(),
                                     headers={'Content-Type': 'application/json'})
    started = time.monotonic()
    with urllib.request.urlopen(request, timeout=120) as response:
        reply = json.load(response)
    ms = round((time.monotonic()-started)*1000)
    choice = reply['choices'][0]
    calls = choice['message'].get('tool_calls') or []
    point, hit = None, False
    if choice['finish_reason'] in ('stop', 'tool_calls') and calls:
        f = calls[0]['function']
        if f['name'] == 'Click':
            args = json.loads(f['arguments'])
            schema = next(t['function']['parameters'] for t in tools if t['function']['name'] == 'Click')
            validate(args, schema)
            point = args.get('point')
            if point:
                x, y = point
                hit = x0 <= x * 959 / 999 <= x1 and y0 <= y * 599 / 999 <= y1
    return dict(seed=seed, ms=ms, calls=len(calls), first=calls[0]['function']['name'] if calls else None,
                point=point, hit=hit, usage=reply.get('usage'))


if __name__ == '__main__':
    for file, (_, sha) in FILES.items():
        assert hashlib.sha256((ROOT/'codebook'/'osworld-verified'/file).read_bytes()).hexdigest() == sha
    contract = load_contract(ROOT)
    for seed in range(5):
        try:
            print(json.dumps(probe(seed, *contract)))
        except (ValueError, KeyError, OSError) as error:
            print(json.dumps(dict(seed=seed, hit=False, error=str(error)[:160])))
