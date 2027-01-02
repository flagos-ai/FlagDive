"""Optional loopback Innata-0 service for the fixed E4 conveyor camera."""
import argparse
import base64
import hashlib
import io
import json
from threading import Lock
from typing import Literal

from PIL import Image


def belt_image(jpeg):
    with Image.open(io.BytesIO(jpeg)) as frame:
        if frame.format != "JPEG" or frame.size != (1024, 512):
            raise ValueError("Expected the calibrated E4 JPEG")
        # Belt edges at rows 176 and 336, plus 16 pixels on either side.
        return frame.crop((0, 160, 1024, 352)).convert("RGB")


class PointGrammar:
    """Token trie for {"x":0..1000,"y":0..1000} with shared field suffixes."""

    def __init__(self, tokenizer):
        self.root = {}

        def encode(text):
            tokens = tokenizer.encode(text, add_special_tokens=False)
            if not tokens or tokenizer.decode(tokens) != text:
                raise ValueError("Tokenizer cannot represent point grammar")
            return tokens

        def append(node, tokens):
            for token in tokens:
                node = node.setdefault(token, {})
            return node

        x = append(self.root, encode('{"x":'))
        y = {}
        end = {tokenizer.eos_token_id: {}}
        separator = encode(',"y":')
        close = encode('}')
        for value in range(1001):
            digits = encode(str(value))
            # A number may terminate or continue, but never exceed 1000.
            for field, suffix, target in ((x, separator, y), (y, close, end)):
                branch = append(field, digits + suffix[:-1])
                if suffix[-1] in branch:
                    raise ValueError("Ambiguous coordinate tokenization")
                branch[suffix[-1]] = target

    def allowed(self, prefix):
        node = self.root
        for token in prefix:
            node = node[token]
        return list(node)


def main():
    import torch
    import uvicorn
    from fastapi import FastAPI, HTTPException
    from pydantic import BaseModel, Field
    from transformers import AutoProcessor, Qwen3VLForConditionalGeneration, set_seed

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint-path", required=True)
    parser.add_argument("--port", type=int, default=18081)
    args = parser.parse_args()
    set_seed(1)
    processor = AutoProcessor.from_pretrained(args.checkpoint_path, local_files_only=True)
    grammar = PointGrammar(processor.tokenizer)
    model = Qwen3VLForConditionalGeneration.from_pretrained(
        args.checkpoint_path, local_files_only=True, dtype=torch.bfloat16, attn_implementation="sdpa"
    ).to("cuda").eval()
    torch.cuda.synchronize()
    lock = Lock()
    app = FastAPI()

    class Observation(BaseModel, extra="forbid"):
        jpeg: str = Field(max_length=700000)
        color: Literal["red", "blue"]

    @app.get("/healthz")
    def health():
        return {"status": "ready", "mode": "belt-json-v1"}

    @app.post("/point")
    def point(data: Observation):
        try:
            jpeg = base64.b64decode(data.jpeg, validate=True)
            crop = belt_image(jpeg)
        except (ValueError, OSError, Image.DecompressionBombError):
            raise HTTPException(422, "Invalid E4 image") from None
        prompt = (
            f"Point to the center of the {data.color} parcel on the conveyor. "
            'Return only a JSON object with integer values of the form '
            '{"x": ..., "y": ...}. Normalize both coordinates to [0, 1000], '
            'with (0, 0) at the top left and (1000, 1000) at the bottom right.'
        )
        messages = [dict(role="user", content=[
            dict(type="image", image=crop), dict(type="text", text=prompt)
        ])]
        with lock, torch.inference_mode():
            set_seed(1)
            inputs = processor.apply_chat_template(
                messages, tokenize=True, add_generation_prompt=True, return_dict=True, return_tensors="pt"
            ).to("cuda")
            start = inputs.input_ids.shape[-1]
            ids = model.generate(
                **inputs, do_sample=False, max_new_tokens=64,
                prefix_allowed_tokens_fn=lambda _, tokens: grammar.allowed(tokens[start:].tolist()),
            )
            text = processor.batch_decode(ids[:, start:], skip_special_tokens=True)[0]
        return dict(sha=hashlib.sha256(jpeg).hexdigest(), color=data.color, mode="belt-json-v1",
                    point=json.loads(text), response=text)

    uvicorn.run(app, host="127.0.0.1", port=args.port, access_log=False)


if __name__ == "__main__":
    main()
