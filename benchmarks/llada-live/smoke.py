"""Private-loopback transport and inference check. Never dispatches model output."""
import argparse
import base64
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from itertools import count
import math
import time
import wave

from PIL import Image, ImageDraw
from websockets.sync.client import connect


MODEL = "MiniCPM-o-5_5"
URI = "ws://127.0.0.1:51386/v1/realtime?model=" + MODEL


def image(index):
    canvas = Image.new("RGB", (640, 360), "#173650")
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((4 + index % 600, 160, 30 + index % 600, 190), fill="#54efc1")
    png = BytesIO()
    canvas.save(png, "PNG")
    return base64.b64encode(png.getvalue()).decode()


def run(pcm, delegate=False):
    counts = Counter()
    units = 0
    start = time.monotonic()
    with connect(URI, open_timeout=20, close_timeout=4, proxy=None, max_queue=2048) as ws:
        seq = count(1)
        def send(kind, **values):
            ws.send(json.dumps({"type": kind, "event_id": f"lab-{next(seq)}", **values}))

        def receive():
            msg = json.loads(ws.recv(timeout=90))
            kind = msg["type"]
            counts[kind] += 1
            if kind in ("error", "session.error"):
                raise RuntimeError(str(msg.get("error"))[:300])
            return msg

        assert receive()["type"] == "session.created"
        settings = {"type": "realtime", "tools": [], "sglang": {"stack_frames": 10}}
        if delegate:
            schema = {"name": "delegate", "description": "向桌面助手委派完整任务。",
                      "parameters": {"type": "object", "properties": {"task": {"type": "string"}},
                                     "required": ["task"]}}
            settings["instructions"] = ("You are operating in duplex Agent mode. "
                                        "听完用户要求后，将需要操作电脑的任务原样交给桌面助手。"
                                        "不得假装已执行。")
            settings["tools"] = [{"type": "function", **schema}]
            spec = json.dumps([{"type": "function", "function": schema}], ensure_ascii=False)
            settings["sglang"]["post_audio_instructions"] = (
                "You are provided with function signatures within <tools></tools> XML tags:\n"
                f"<tools>\n{spec}\n</tools>\n"
                'Format each call as XML: <function name="function-name">'
                '<param name="param-name">param-value</param></function>')
        send("session.update", session=settings)
        msg = receive()
        assert msg["type"] == "session.updated", msg["type"]
        session = msg["session"]
        grants = session["sglang"]["granted"]
        assert session["model"] == MODEL and grants["native_full_duplex"]
        assert grants["native_unit_ms"] == 1000 and grants["tool_result_receipts"]
        assert grants["input_image_format"]["max_frames_per_unit"] >= 10
        assert session["audio"]["input"]["format"]["rate"] == 16000
        assert session["audio"]["output"]["format"]["rate"] == 24000
        print("ready_ms", round((time.monotonic() - start) * 1000), flush=True)
        start = time.monotonic()
        def drain():
            nonlocal units
            while True:
                msg = receive()
                kind = msg["type"]
                if kind == "response.output_audio.delta" and counts[kind] == 1:
                    print("first_audio_ms", round((time.monotonic()-start)*1000))
                if kind == "response.function_call_arguments.done":
                    print(json.dumps({"call": msg.get("name"), "args": msg.get("arguments"),
                                      "completed_units": units, "call_ms": round((time.monotonic()-start)*1000)}, ensure_ascii=False)[:600])
                if kind == "sglang.unit.done":
                    media = msg["sglang"]["media_time"]
                    if media["duration_ms"]:
                        assert media["duration_ms"] == 1000 and media["t_start_ms"] == units * 1000
                        units += 1
                if kind == "sglang.input_audio.drained":
                    assert msg["consumed_ms"] == msg["accepted_end_ms"] == len(pcm) // 32
                    assert not msg["padding_ms"] and not msg["discarded_ms"]
                    send("session.close")
                if kind == "session.closed":
                    break

        with ThreadPoolExecutor(max_workers=1) as pool:
            incoming = pool.submit(drain)
            for i in range(len(pcm) // 640):
                time.sleep(max(0, start + i * .02 - time.monotonic()))
                if i % 5 == 0:
                    send("sglang.input_image.append", image=image(i // 5), sglang={"t_ms": i * 20})
                send("input_audio_buffer.append", sglang={"seq": i, "t_start_ms": i * 20},
                     audio=base64.b64encode(pcm[i * 640:(i + 1) * 640]).decode())
            send("sglang.input_audio.end")
            incoming.result()
    print(json.dumps(dict(events=counts, units=units, wall_ms=round((time.monotonic() - start)*1000))))
    assert units * 32000 == len(pcm)
    assert counts["sglang.input_image.accepted"] == units * 10
    assert counts["sglang.input_audio.accepted"] == units * 50


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("input", nargs="?")
    parser.add_argument("--delegate", action="store_true", help="Observe calls only, never dispatch.")
    args = parser.parse_args()
    samples = b""
    if args.input:
        with wave.open(args.input, "rb") as wav:
            assert wav.getparams()[:3] == (1, 2, 16000) and wav.getnframes() <= 240000
            samples = wav.readframes(wav.getnframes())
    run(samples.ljust((math.ceil(len(samples) / 32000) + 4) * 32000, b"\0"), args.delegate)
