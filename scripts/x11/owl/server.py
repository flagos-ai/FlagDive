"""Point-only probe for the isolated seat. No desktop or agent dependencies."""
import argparse
import ast
import base64
import hashlib
from http.server import BaseHTTPRequestHandler, HTTPServer
from io import BytesIO
import json
from pathlib import Path
import re
import time


def official_prompt(path):
    # Read the pinned Mobile-Agent-v3.5 benchmark as data. Never import the
    # dataset runner, execute upstream source or interpret generated actions.
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != '1da555ab0803b3f536b5c77729befccf21e130975d806db7d04c5a8a58d9fe96':
        raise ValueError('Unexpected MobileAgent benchmark revision')
    for item in ast.parse(raw).body:
        if isinstance(item, ast.Assign) and getattr(item.targets[0], 'id', '') == 'only_two_action_system_prompt':
            return ast.literal_eval(item.value)
    raise ValueError('Missing grounding prompt')


def unique(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError('Duplicate field')
    return obj


def point(text):
    # Unlike the upstream scorer, never guess from free text or default to (0,0).
    match = re.fullmatch(r'\s*<tool_call>\s*(\{.*?\})\s*</tool_call>\s*', text, re.S)
    if not match:
        return None
    try:
        call = json.loads(match[1], object_pairs_hook=unique)
        args = call['arguments']
        xy = args['coordinate']
        if (set(call) == {'name', 'arguments'} and call['name'] == 'computer_use'
                and set(args) == {'action', 'coordinate'} and args['action'] in ('mouse_move', 'left_click')
                and isinstance(xy, list) and len(xy) == 2
                and all(type(v) is int and 0 <= v <= 1000 for v in xy)):
            return xy
    except (ValueError, KeyError, TypeError):
        pass
    return None


def locator(weights, prompt, sglang=False):
    if sglang:
        import os
        os.environ.update(HF_HUB_OFFLINE='1', SGLANG_VLM_CACHE_SIZE_MB='0')
    import torch
    from transformers import AutoProcessor, Qwen3VLForConditionalGeneration
    processor = AutoProcessor.from_pretrained(weights, local_files_only=True)
    if sglang:
        from sglang import Engine
        model = Engine(model_path=str(weights.resolve(strict=True)), trust_remote_code=False,
                       context_length=8192, max_total_tokens=8192, max_running_requests=1,
                       mem_fraction_static=0.32, cuda_graph_max_bs_decode=1, disable_radix_cache=True,
                       attention_backend='triton', sampling_backend='pytorch', log_level='warning')
    else:
        model = Qwen3VLForConditionalGeneration.from_pretrained(
            weights, local_files_only=True, dtype=torch.bfloat16, attn_implementation='sdpa').to('cuda').eval()

    @torch.inference_mode()
    def locate(image, description):
        messages = [
            {'role': 'system', 'content': [{'type': 'text', 'text': prompt}]},
            {'role': 'user', 'content': [{'type': 'image'}, {'type': 'text', 'text': description}]}
        ]
        text = processor.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        if sglang:
            result = model.generate(prompt=text, image_data=[image],
                                    sampling_params={'temperature': 0, 'max_new_tokens': 96})
            return point(result['text'])
        batch = processor(text=[text], images=[image], return_tensors='pt').to('cuda')
        ids = model.generate(**batch, do_sample=False, max_new_tokens=96)
        output = processor.decode(ids[0, batch.input_ids.shape[1]:], skip_special_tokens=True)
        return point(output)

    return locate


def decode_image(request, source_jpeg=False):
    """Keep the existing PNG path for frames that require resizing or conversion."""
    from PIL import Image
    jpeg = 'jpeg' in request
    field = 'jpeg' if jpeg else 'png'
    if set(request) != {'target', 'frame', field} or (jpeg and not source_jpeg):
        raise ValueError('Unexpected image encoding')
    raw = base64.b64decode(request[field], validate=True)
    if jpeg and hashlib.sha256(raw).hexdigest() != request['frame']:
        raise ValueError('Mismatched source frame')
    with Image.open(BytesIO(raw), formats=[field.upper()]) as image:
        if image.width * image.height > 2000000:
            raise ValueError('Image too large')
        return image.convert('RGB')


def serve(size, port, locate, source_jpeg=False):
    from PIL import Image

    class Request(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_POST(self):
            try:
                self.connection.settimeout(5)
                length = int(self.headers['Content-Length'])
                if self.path != '/locate' or not 0 < length <= 4000000:
                    raise ValueError()
                request = json.loads(self.rfile.read(length), object_pairs_hook=unique)
                frame, target = request['frame'], request['target']
                if not (re.fullmatch('[a-f0-9]{64}', frame) and 1 <= len(target) <= 128
                        and isinstance(target, str) and target.isprintable() and '<|' not in target):
                    raise ValueError()
                image = decode_image(request, source_jpeg)
            except (ValueError, KeyError, OSError, TypeError, Image.DecompressionBombError):
                self.send_error(400)
                return
            start = time.monotonic()
            xy = locate(image, target)
            ms = round(1000 * (time.monotonic() - start))
            body = json.dumps(dict(size=size, frame=frame, point=xy, inference_ms=ms)).encode()
            self.send_response(200)
            if source_jpeg:
                self.send_header('X-FlagDive-Source-JPEG', 'sha256')
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    with HTTPServer(('127.0.0.1', port), Request) as server:
        print('ready', size, port, flush=True)
        server.serve_forever()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('size', choices=['2b', '4b'])
    parser.add_argument('weights', type=Path)
    parser.add_argument('benchmark', type=Path)
    parser.add_argument('--sglang', action='store_true', help='Run the optional 4B worker on loopback 51282')
    parser.add_argument('--source-jpeg', action='store_true', help='Accept original digest-bound JPEG snapshots')
    args = parser.parse_args()
    if args.sglang and args.size != '4b':
        parser.error('the SGLang comparison requires 4b')
    locate = locator(args.weights, official_prompt(args.benchmark), args.sglang)
    if args.sglang:
        # Compile first-use GPU kernels before advertising readiness. The real
        # click timeout and fresh image requirements remain unchanged.
        from PIL import Image
        locate(Image.new('RGB', (1024, 768), 'white'), 'center of the screen')
    serve(args.size, 51282 if args.sglang else {'2b': 51279, '4b': 51280}[args.size], locate, args.source_jpeg)
