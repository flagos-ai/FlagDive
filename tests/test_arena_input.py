import io
import os
from unittest import TestCase, mock

from PIL import Image, ImageDraw

from benchmarks.host import HeldInput, act, capture, check_target, dispatch_current, live_driver, pump, remember
from benchmarks.host import BrowserFrames, Requests


def sample(name, rect=None, created=5):
    image = Image.new("RGB", (1280, 800), "black")
    if rect is not None:
        ImageDraw.Draw(image).rectangle(rect, fill="white")
    data = io.BytesIO()
    image.save(data, "JPEG", quality=91)
    return name, data.getvalue(), created


class BrowserControls(TestCase):
    def test_source_image_preserves_pixels_and_cannot_change_the_reference(self):
        import hashlib
        from benchmarks.host import snapshot_payload
        from scripts.x11.owl.server import decode_image
        raw = sample('source', (240, 16, 370, 195))[1]
        digest = hashlib.sha256(raw).hexdigest()
        jpeg = dict(target='icon', frame=digest, **snapshot_payload(raw, True))
        png = dict(target='icon', frame=digest, **snapshot_payload(raw, False))
        self.assertEqual(decode_image(png).tobytes(), decode_image(jpeg, True).tobytes())
        with self.assertRaises(ValueError):
            decode_image(jpeg)
        for invalid in (dict(jpeg, frame='a'*64), dict(jpeg, png=png['png']), dict(jpeg, jpeg='!')):
            with self.assertRaises(ValueError):
                decode_image(invalid, True)

    def frames(self):
        return self.make_frames(None)

    def make_frames(self, view):
        with mock.patch.dict("sys.modules", {"av": mock.Mock()}), mock.patch("benchmarks.host.encoder"):
            queue = mock.Mock()
            queue.revoked.return_value = False
            queue.demand.return_value = False
            return BrowserFrames(mock.Mock(), queue, mock.Mock(return_value=True), view)

    def test_display_scope_loss_is_permanent_even_if_a_popup_closes_during_drag(self):
        frames = self.make_frames(mock.Mock())
        held = HeldInput(frames.page, frames.checkpoint)
        frames.n = 1
        frames.cache.append(("first", b"", 1))
        event, popup = frames.page.context.on.call_args.args
        self.assertEqual(event, "page")
        frames.page.mouse.down.side_effect = popup
        with mock.patch("benchmarks.host.time.monotonic", return_value=1.1):
            with self.assertRaises(InterruptedError):
                frames.dispatch(held, dict(action="drag", at=[0, 1], end=[100, 101], observed=0, basis=0))
        frames.page.mouse.up.assert_called_once()
        frames.page.mouse.move.assert_called_once_with(0, 1)
        with self.assertRaisesRegex(ValueError, "Lost display scope"):
            frames.read()
        frames.view.capture.assert_not_called()

    def test_display_rechecks_exclusive_geometry_before_input(self):
        frames = self.make_frames(mock.Mock())
        frames.view.verify.side_effect = RuntimeError("new window")
        held = mock.Mock()
        with self.assertRaisesRegex(RuntimeError, "new window"):
            frames.dispatch(held, dict(action="click", at=[12, 3], observed=0, basis=0))
        held.dispatch.assert_not_called()

    def test_inflight_images_need_demand_and_cannot_authorize_input(self):
        frames = self.frames()
        frames.start = 10
        frames.cache.append(("old", b"", 0))
        event = dict(timestamp=10290, data=b"image")
        with mock.patch("benchmarks.host.time.time", return_value=10.3), mock.patch("benchmarks.host.encode") as encode:
            for t in (0, 9900, 10000, 10100, 10500):
                frames.frame(dict(event, timestamp=t))
            frames.requests.take_frame.assert_not_called()
            frames.requests.take_frame.return_value = False
            frames.frame(event)
            frames.requests.take_frame.return_value = True
            frames.current.return_value = False
            frames.frame(event)
            frames.current.return_value = True
            frames.requests.revoked.return_value = True
            frames.frame(event)
            encode.assert_not_called()
            frames.requests.revoked.return_value = False
            frames.frame(event)
            frames.frame(event)
            self.assertEqual(frames.cache, [])
            self.assertEqual(frames.n, 1)
            self.assertEqual(dispatch_current(mock.Mock(), dict(action="click", observed=0), frames.cache, 1),
                             "expired_input")
            encode.assert_called_once()

    def test_read_after_input_ignores_buffered_image_and_emits_only_once(self):
        frames = self.frames()
        def deliver(_):
            for ts in [9999, 10003, 10004]:
                frames.frame(dict(timestamp=ts, data=str(ts)))
        frames.page.wait_for_timeout.side_effect = deliver
        with mock.patch("benchmarks.host.time.time", side_effect=[10, 10.01, 10.01]), \
             mock.patch("benchmarks.host.encode", side_effect=lambda data, *args: (data, b"", args[-1])) as encode:
            frames.read()
        self.assertEqual(frames.n, 1)
        self.assertEqual(frames.cache[0][0], "10003")
        encode.assert_called_once()

    def test_callback_failure_is_not_a_post_and_drag_releases(self):
        frames = self.frames()
        held = HeldInput(frames.page, frames.checkpoint)
        frames.n = 1
        frames.cache.append(("first", b"", 1))
        frames.page.mouse.down.side_effect = lambda: frames.frame(dict(timestamp=10002, data=b"bad"))
        with mock.patch("benchmarks.host.time.time", side_effect=[10, 10.01]), \
             mock.patch("benchmarks.host.time.monotonic", return_value=1.1), \
             mock.patch("benchmarks.host.encode", side_effect=ValueError("wrong size")):
            with self.assertRaisesRegex(ValueError, "wrong size"):
                frames.dispatch(held, dict(action="drag", at=[0, 1], end=[100, 101], observed=0, basis=0))
        frames.page.mouse.up.assert_called_once()
        frames.page.mouse.move.assert_called_once_with(0, 1)
        self.assertIsNone(frames.start)

    def test_request_stream_retains_split_commands_and_prioritizes_revocation(self):
        r, w = os.pipe()
        with os.fdopen(r, "rb"), os.fdopen(w, "wb", buffering=0) as sender:
            q = Requests(r)
            sender.write(b'{"type":"fr')
            self.assertFalse(q.revoked())
            self.assertFalse(q.take_frame())
            sender.write(b'ame"}\n{"type":"input"}\n{"type":"frame"}\n')
            self.assertFalse(q.revoked())
            self.assertTrue(q.take_frame())
            self.assertFalse(q.take_frame())
            sender.write(b'{"type":"release"}\n')
            self.assertTrue(q.revoked())
            self.assertEqual([m["type"] for m in q.queue], ["input", "frame", "release"])
            sender.close()
            self.assertTrue(q.revoked())
            self.assertTrue(q.closed)

    def test_display_demand_preserves_order_and_never_overtakes_revocation(self):
        for stop in ("end", "settle", "release", None):
            with self.subTest(stop=stop):
                r, w = os.pipe()
                with os.fdopen(r, "rb"), os.fdopen(w, "wb", buffering=0) as sender:
                    q = Requests(r)
                    sender.write(b'{"type":"input"}\n{"type":"frame"}\n{"type":"snapshot"}\n')
                    self.assertTrue(q.demand())
                    self.assertFalse(q.demand())
                    self.assertEqual([m["type"] for m in q.queue], ["input", "snapshot"])
                    sender.write(b'{"type":"frame"}\n')
                    q.read(0)
                    if stop:
                        sender.write(('{"type":"' + stop + '"}\n').encode())
                    else:
                        sender.close()
                    self.assertFalse(q.demand())
                    self.assertEqual([m["type"] for m in q.queue][:3], ["input", "snapshot", "frame"])
                    self.assertTrue(q.revoked())

    def test_only_screenshot_timeouts_retry_within_the_original_budget(self):
        api = mock.Mock(TimeoutError=TimeoutError)
        with mock.patch.dict("sys.modules", {"playwright.sync_api": api, "av": mock.Mock()}), \
             mock.patch("benchmarks.host.send") as send:
            for error, elapsed, count in [(TimeoutError, .40, 2), (TimeoutError, 1.21, 1),
                                          (RuntimeError, .05, 1)]:
                page = mock.Mock()
                page.screenshot.side_effect = error
                with mock.patch("benchmarks.host.time.monotonic", side_effect=[1, 1 + elapsed]):
                    with self.assertRaises(error):
                        capture(page, None, None, 0)
                self.assertEqual(page.screenshot.call_count, count)
                self.assertEqual(page.screenshot.call_args_list[0].kwargs["timeout"], 300)
                if count == 2:
                    self.assertLessEqual(page.screenshot.call_args.kwargs["timeout"], 800)
            send.assert_not_called()

    def test_operator_rechecks_the_observation_before_posting_any_input(self):
        writer = mock.Mock()
        writer.dispatch.return_value = None
        cache = [("same pixels", b"", 10 + n / 10) for n in range(7)]
        with mock.patch("benchmarks.host.time.monotonic", return_value=10.60):
            for kind in ("click", "drag", "type", "hold", "move", "key"):
                for serial in (None, True, 2.0, -1, 0, 7):
                    reason = dispatch_current(writer, dict(action=kind, observed=serial), cache, 7)
                    self.assertEqual(reason, "expired_input")
            writer.dispatch.assert_not_called()
            cmd = dict(action="key", key="x", observed=1)
            self.assertIsNone(dispatch_current(writer, cmd, cache, 7))
            writer.dispatch.assert_called_once_with(cmd)

    def test_live_admission_cannot_replace_the_original_contact_or_either_drag_endpoint(self):
        first = sample("before", created=4.9)
        held = mock.Mock(deadline=None, key=None)
        held.dispatch.return_value = None
        click = dict(action="click", at=[200, 200], observed=8, basis=0)
        drag = dict(click, action="drag", end=[650, 400])
        changed = sample("near", (200, 200, 214, 230), 5.7)
        destination = sample("end", (650, 400, 662, 420), 5.7)
        far = sample("other", (1020, 490, 1030, 500), 5.7)
        def send(cmd, last):
            return dispatch_current(held, cmd, [first]*8 + [last], 9)
        with mock.patch("benchmarks.host.time.monotonic", return_value=5.8):
            for wrong in (None, True, 0.0, -1, 9):
                self.assertEqual(send(dict(click, basis=wrong), far), "expired_input")
            for cmd in (click, drag, dict(click, action="hold")):
                self.assertEqual(send(cmd, changed), "target_changed")
            self.assertEqual(send(drag, destination), "target_changed")
            held.deadline = 6
            self.assertEqual(send(dict(click, action="move"), changed), "target_changed")
            held.dispatch.assert_not_called()
            held.deadline = None
            self.assertIsNone(send(drag, far))
            held.dispatch.assert_called_once_with(drag)
        # The original basis must still be inside the lease, even after
        # comparison and even if an identical capture just arrived.
        with mock.patch("benchmarks.host.time.monotonic", return_value=6.2):
            self.assertEqual(send(click, sample("before", created=6.15)), "expired_input")
            held.dispatch.assert_called_once_with(drag)

    def test_only_verified_clicks_have_the_original_locator_budget(self):
        writer = mock.Mock()
        writer.dispatch.return_value = None
        cache = [("target", b"", 1+i/10) for i in range(11)]
        cmd = dict(action="click", observed=0, reference="target")
        with mock.patch("benchmarks.host.time.monotonic", return_value=2.05):
            for bad, verdict in [(cmd, None), (cmd, "changed"), (dict(cmd, reference="new"), "exact"),
                                 (dict(cmd, action="key"), "exact")]:
                self.assertEqual(dispatch_current(writer, bad, cache, 11, verdict), "expired_target")
            self.assertEqual(dispatch_current(writer, dict(action="click", observed=0), cache, 11),
                             "expired_input")
            writer.dispatch.assert_not_called()
            self.assertIsNone(dispatch_current(writer, cmd, cache, 11, "stable_target"))
        with mock.patch("benchmarks.host.time.monotonic", return_value=2.2):
            self.assertEqual(dispatch_current(writer, cmd, cache, 11, "exact"), "expired_input")
        writer.dispatch.assert_called_once_with(cmd)

    def test_stall_retires_old_commands_and_allows_owned_release(self):
        held = HeldInput(mock.Mock())
        held.dispatch(dict(action="hold", key="a"))
        old = dict(action="key", key="b", observed=0)
        with mock.patch("benchmarks.host.time.monotonic", return_value=4.32):
            cache = [("old", b"", 4)]
            self.assertEqual(dispatch_current(held, old, cache, 1), "expired_input")
            remember(cache, ("delayed", b"", 4.01))
            self.assertFalse(cache)
            self.assertIsNone(dispatch_current(held, dict(action="release"), cache, 2))
            held.page.keyboard.up.assert_called_once_with("a")
            remember(cache, ("new", b"", 4.31))
            self.assertEqual(dispatch_current(held, old, cache, 3), "expired_input")
            held.page.keyboard.press.assert_not_called()
            self.assertIsNone(dispatch_current(held, dict(old, observed=2), cache, 3))
            held.page.keyboard.press.assert_called_once_with("b")

    def test_interrupted_capture_history_keeps_only_a_bounded_contiguous_suffix(self):
        cache = [("old", b"", 1)]
        for n in range(24):
            stamp = 1.4+n/10
            with mock.patch("benchmarks.host.time.monotonic", return_value=stamp+.012):
                remember(cache, (str(n), b"", stamp))
            self.assertNotEqual(cache[0][0], "old")
        self.assertEqual([x[0] for x in cache], list(map(str, range(11, 24))))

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
                                           mock.call.mouse.move(319.75, 199.75), mock.call.mouse.up()])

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
