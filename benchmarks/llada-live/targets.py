"""Seeded synthetic vision fixtures shared by the isolated probes."""
import base64
import io
import random

from PIL import Image, ImageDraw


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
