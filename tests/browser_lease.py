"""Offline input fixture for browser-lease.cjs. No benchmark or model."""
import hashlib
import json
import sys

from playwright.sync_api import sync_playwright

from benchmarks.host import HeldInput


def report(page, status):
    frame = page.screenshot(type="jpeg")
    state = page.evaluate("() => ({presses, releases, down})")
    print(json.dumps(dict(state, stamp=hashlib.sha256(frame).hexdigest(), status=status)), flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True)
    context = browser.new_context(offline=True, service_workers="block",
                                  viewport={"width": 1280, "height": 800})
    page = context.new_page()
    page.set_content("""<body style="margin:0"><script>
      window.presses = window.releases = 0
      window.down = false
      for (const event of ['mousedown','keydown','mouseup','keyup']) {
        addEventListener(event, e => {
          window.down = e.type.endsWith('down')
          if (window.down) window.presses++
          else window.releases++
          document.body.style.backgroundColor = window.down ? '#18B' : 'white'
        })
      }
    </script>""")
    lease = HeldInput(page)
    try:
        report(page, "ready")
        for line in sys.stdin:
            report(page, lease.dispatch(json.loads(line)))
    finally:
        lease.release()
        context.close()
        browser.close()
