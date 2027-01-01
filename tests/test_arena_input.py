import io
import os
from unittest import TestCase, mock

from PIL import Image, ImageDraw

from benchmarks.host import HeldInput, act, check_target, live_driver, pump


def sample(name, rect=None, created=5):
    image = Image.new("RGB", (1280, 800), "black")
    if rect is not None:
        ImageDraw.Draw(image).rectangle(rect, fill="white")
    data = io.BytesIO()
    image.save(data, "JPEG", quality=91)
    return name, data.getvalue(), created


class BrowserControls(TestCase):
    def test_pcm_clock_does_not_backfill_before_listen_or_after_stop(self):
        gate = mock.Mock()
        gate.is_set.side_effect = [False, True, True, False]
        raw = b"".join(bytes([i])*640 for i in range(4))
        with mock.patch("benchmarks.host.send") as send, mock.patch(
                "benchmarks.host.source_us", side_effect=[40000, 65000]):
            pump(io.BytesIO(raw), gate)
        import base64
        self.assertEqual(send.call_args_list, [
            mock.call("pcm", seq=0, read_us=40000, data=base64.b64encode(bytes([1])*640).decode()),
            mock.call("pcm", seq=1, read_us=65000, data=base64.b64encode(bytes([2])*640).decode())])

    def test_check_both_points_before_drag_and_release_on_failure(self):
        page = mock.Mock()
        for bad in [[0, 800], [-1, 5], [True, 6], [1280, 0]]:
            with self.assertRaises(ValueError):
                act(page, dict(action="drag", at=[30, 40], end=bad))
        self.assertFalse(page.mock_calls)
        page.mouse.move.side_effect = [None, RuntimeError("lost focus")]
        with self.assertRaisesRegex(RuntimeError, "lost focus"):
            act(page, dict(action="drag", at=[0, 0], end=[1279, 799]))
        self.assertEqual(page.mock_calls, [mock.call.mouse.move(0, 0), mock.call.mouse.down(),
                                           mock.call.mouse.move(1279, 799, steps=4), mock.call.mouse.up()])

    def test_capture_setting_is_local_to_the_driver_even_on_startup_failure(self):
        import sys
        pw = mock.Mock()
        key = "PW_TEST_SCREENSHOT_NO_FONTS_READY"
        for previous in (None, "old"):
            with mock.patch.dict(os.environ), mock.patch.dict(sys.modules, {"playwright.sync_api": pw}):
                if previous is None:
                    os.environ.pop(key, None)
                else:
                    os.environ[key] = previous
                driver = mock.Mock()
                def start():
                    self.assertEqual(os.environ[key], "1")
                    return driver
                pw.sync_playwright.return_value.start.side_effect = start
                with live_driver() as running:
                    self.assertIs(running, driver)
                    self.assertEqual(os.environ.get(key), previous)
                driver.stop.assert_called_once_with()
                pw.sync_playwright.return_value.start.side_effect = RuntimeError("driver error")
                with self.assertRaises(RuntimeError), live_driver():
                    self.fail("driver did not start")
                self.assertEqual(os.environ.get(key), previous)

    def test_target_and_context_must_both_be_stable(self):
        first = sample("old")
        distant = sample("other", (45, 20, 64, 39), 5.7)
        local = sample("target", (500, 400, 501, 401), 5.7)
        new = sample("scene", (25, 25, 300, 300), 5.7)
        for frame, status in [(distant, "stable_target"), (local, "target_changed"), (new, "scene_changed")]:
            self.assertEqual(check_target([first, frame], "old", [500, 400], 5.8), status)
        self.assertEqual(check_target([first], "old", [0, 0], 5.2), "exact")
        self.assertEqual(check_target([first], "old", [1, 1], 5.6), "expired_target")
        self.assertEqual(check_target([distant], "old", [1, 1], 5.8), "expired_target")
        self.assertEqual(check_target([first, sample("late", None, 6.4)], "old", [1, 1], 6.5), "expired_target")
        with self.assertRaises(ValueError):
            check_target([first], "old", [-1, 0], 5.2)

    def test_lease_is_exclusive_and_move_does_not_renew(self):
        page = mock.Mock()
        held = HeldInput(page)
        self.assertIsNone(held.dispatch(dict(action="hold", at=[11, 7])))
        expiry = held.deadline
        self.assertEqual(held.dispatch(dict(action="key", key="a")), "release_required")
        self.assertEqual(held.dispatch(dict(action="hold", key="b")), "release_required")
        held.dispatch(dict(action="move", at=[25, 37]))
        self.assertEqual(held.deadline, expiry)
        self.assertIsNone(held.dispatch(dict(action="release")))
        self.assertEqual(held.dispatch(dict(action="release")), "nothing_held")
        self.assertEqual(page.mock_calls, [mock.call.mouse.move(11, 7), mock.call.mouse.down(),
                                           mock.call.mouse.move(25, 37), mock.call.mouse.up()])

    def test_expired_or_disconnected_input_is_released_once(self):
        for expired in [False, True]:
            page = mock.Mock()
            held = HeldInput(page)
            held.dispatch(dict(action="hold", key="r"))
            if expired:
                held.deadline = 1
            read, write = os.pipe()
            os.close(write)
            try:
                with mock.patch("benchmarks.host.send") as notify:
                    self.assertEqual(list(held.commands(read)), [])
                    self.assertEqual(notify.call_count, int(expired))
            finally:
                os.close(read)
            page.keyboard.up.assert_called_once_with("r")
            self.assertIsNone(held.deadline)

    def test_no_control_characters_or_arbitrary_key_names(self):
        page = mock.Mock()
        for text in ["ab\n", "1" * 25, "js:alert('hello')", "a\x00b"]:
            with self.assertRaises(ValueError):
                act(page, dict(action="type", text=text))
        with self.assertRaises(ValueError):
            HeldInput(page).dispatch(dict(action="hold", key="Meta"))
        self.assertFalse(page.mock_calls)
        act(page, dict(action="type", text="=3+2"))
        page.keyboard.type.assert_called_once_with("=3+2")
