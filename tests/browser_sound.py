"""Linux only. Calibrate browser audio against viewport capture on a private null sink."""
from array import array
import base64
import json
import math
import os
import statistics
import time
from unittest.mock import patch

import av

from benchmarks import host


def fixture(page):
    page.set_content("""<body style="background:black;margin:0"><script>
    document.onclick = async () => {
      const ctx = new AudioContext()
      await ctx.resume()
      const first = ctx.currentTime + 0.7
      for (let i = 0; i < 6; ++i) {
        const t = first + i
        const beep = ctx.createOscillator(), volume = ctx.createGain()
        beep.frequency.value = 1000
        volume.gain.value = 0.2
        beep.connect(volume).connect(ctx.destination)
        beep.start(t)
        beep.stop(t + .3)
      }
      function flash() {
        const age = ctx.currentTime - first
        const lit = age >= 0 && age < 6 && age % 1 < .3
        document.body.style.background = lit ? 'white' : 'black'
        if (age < 6) requestAnimationFrame(flash)
      }
      flash()
    }
    </script>""")


def edges(samples):
    return [ts for i, (ts, active) in enumerate(samples) if active and (not i or not samples[i-1][1])]


def main():
    audio, images, levels = [], [], []
    enc = host.encoder()
    decoder = av.CodecContext.create("mjpeg", "r")
    video = av.CodecContext.create("h264", "r")

    def collect(kind, data, **fields):
        buf = base64.b64decode(data, validate=True)
        if kind == "pcm":
            assert fields["seq"] == len(audio) and len(buf) == 640
            rms = math.sqrt(sum(x*x for x in array("h", buf)) / 320)
            audio.append((fields["read_us"], rms > 300))
            levels.append(rms)
        else:
            assert kind == "frame" and fields["serial"] == len(images)
            frame, = video.decode(av.Packet(buf))
            images.append((fields["ready_us"], frame.to_image().getpixel((640, 400))[0] > 127))

    with patch.object(host, "send", collect), host.sound() as gate, host.live_driver() as pw:
        assert os.environ["PULSE_SERVER"].startswith("unix:") and os.environ["PULSE_SINK"] == "arena"
        with pw.chromium.launch(executable_path="/usr/bin/chromium", chromium_sandbox=True,
                                ignore_default_args=["--mute-audio"]) as browser:
            page = browser.new_page(viewport=host.VIEW, offline=True, service_workers="block")
            fixture(page)
            gate.set()
            try:
                page.mouse.click(100, 100)
                start = time.monotonic()
                while time.monotonic() - start < 7.2:
                    tick = time.monotonic()
                    host.capture(page, enc, decoder, len(images))
                    time.sleep(max(0, tick+.1-time.monotonic()))
            finally:
                gate.clear()
    tones, flashes = edges(audio), edges(images)
    offsets = [round((v-a)/1000, 1) for v, a in zip(flashes, tones)] if len(tones) == len(flashes) else []
    print(json.dumps(dict(packets=len(audio), frames=len(images), tones=len(tones), flashes=len(flashes),
                          peak_rms=round(max(levels, default=0)),
                          flash_minus_tone_ms=offsets, median_ms=statistics.median(offsets) if offsets else None)))
    assert len(flashes) == len(tones) == 6


if __name__ == "__main__":
    main()
