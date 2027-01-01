"""Optional OS pixel source for an isolated, offline Chromium process."""
import io
import os
import re
import time
from pathlib import Path

from PIL import ImageChops, ImageGrab


def check(condition):
    if not condition:
        raise RuntimeError("Lost exclusive browser viewport")


class PrivateView:
    """Calibrate on an empty page before loading anything. Do not inspect page content."""

    def __init__(self, page):
        from Xlib.display import Display
        self.name = os.environ["DISPLAY"]
        auth = Path(os.environ["XAUTHORITY"])
        check(re.fullmatch(r":[1-9][0-9]{1,3}", self.name) and
              auth.parent.name.startswith("xvfb-run.") and auth.stat().st_uid == os.getuid())
        check(page.url == "about:blank" and page.viewport_size == dict(width=1280, height=800))
        self.display = Display(self.name)
        self.root = self.display.screen().root
        g = self.root.get_geometry()
        check((g.width, g.height, g.depth) == (1600, 1000, 24))
        self.window = self.only_window()
        check(self.window.get_wm_class()[-1] == "Chromium")
        # Allow room for the browser's native frame without clipping the CSS viewport.
        self.window.configure(x=0, y=0, width=1280, height=960)
        self.display.sync()
        page.wait_for_timeout(250)
        self.verify()
        a = self.blank(page, "#000")
        b = self.blank(page, "#fff")
        # Only a full black-to-white rectangle at 1:1 scale is acceptable.
        mask = ImageChops.subtract(b, a).convert("L").point(lambda v: 255 if v == 255 else 0)
        box = mask.getbbox()
        check(box and mask.histogram()[255] == 1280 * 800)
        x, y, right, bottom = box
        check((right - x, bottom - y) == (1280, 800) and bottom <= 960)
        self.box = box
        self.verify()

    def only_window(self):
        visible = [w for w in self.root.query_tree().children
                   if w.get_attributes().map_state == 2]
        check(len(visible) == 1)
        return visible[0]

    def verify(self):
        w = self.only_window()
        g = w.get_geometry()
        check(w.id == self.window.id and (g.x, g.y, g.width, g.height) == (0, 0, 1280, 960))

    def blank(self, page, color):
        page.set_content('<style>body{margin:0}div{width:100vw;height:100vh;background:' +
                         color + '}</style><div></div>')
        page.wait_for_timeout(180)
        self.verify()
        return ImageGrab.grab(xdisplay=self.name)

    def capture(self):
        started = time.monotonic()
        self.verify()
        image = ImageGrab.grab(bbox=self.box, xdisplay=self.name)
        self.verify()
        jpeg = io.BytesIO()
        image.save(jpeg, "JPEG", quality=91)
        return jpeg.getvalue(), started

    def close(self):
        self.display.close()
