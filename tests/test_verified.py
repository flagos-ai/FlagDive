"""Exercise the operator boundary with no VM or live task content."""
import io
import json
import unittest
from unittest.mock import patch

from benchmarks.verified import command, episode


class Operator(unittest.TestCase):
    def test_keyboard_and_coordinates(self):
        self.assertEqual(command({"action":"CLICK","x":1919,"y":1079}),
                         {"action_type":"CLICK","parameters":{"x":1919,"y":1079}})
        self.assertEqual(command({"action":"HOTKEY","keys":["ctrl","s"]})["action_type"], "HOTKEY")
        self.assertEqual(command({"action":"DONE"}), "DONE")
        for msg in [{"action":"CLICK","x":True,"y":25},{"action":"MOVE_TO","x":1920,"y":10},
                    {"action":"TYPING","text":"two\nlines"},{"action":"CLICK","x":0,"y":0,"extra":4},
                    {"action":"HOTKEY","keys":["ctrl","alt","t"]},{"action":"EXECUTE","code":"unused"},
                    {"action":"WAIT","seconds":30},{"action":"PRESS","key":"bad-key"}]:
            with self.subTest(msg=msg), self.assertRaises(ValueError):
                command(msg)

    @patch("benchmarks.verified.time.sleep")
    @patch("benchmarks.verified.screenshot", return_value="image")
    def test_actor_has_only_pixels_and_goal_and_no_synthetic_fail(self, inspect, sleep):
        from unittest.mock import call
        class Judge:
            actions=[]
            def reset(self, task_config):
                return dict(screenshot=b"stale")
            def _get_obs(self):
                sleep.assert_called_once_with(60)
                return dict(screenshot=b"image",accessibility_tree="private",terminal="private")
            def step(self, act, pause):
                self.actions.append((act,pause))
                return self._get_obs(), 1, False, {"private":True}
            def evaluate(self):
                assert sleep.call_args_list == [call(60), call(20)]
                return .5

        inputs = io.StringIO("".join(json.dumps(dict(step=i,input={"action":"WAIT"}))+"\n" for i in range(31)))
        outputs = []
        judge = Judge()
        result = episode(judge, dict(instruction="instruction",evaluator="secret"), outputs.append, inputs)
        self.assertEqual(result,dict(reward=.5,steps=30,status="evaluated"))
        self.assertEqual(judge.actions, [("WAIT",2)]*30)
        self.assertEqual(inspect.call_args_list, [call(b"image")]*30)
        self.assertEqual(set(outputs[0]), {"type","step","jpeg","instruction"})
        self.assertEqual(set(outputs[-2]), {"type","step","jpeg"})
        self.assertEqual(outputs[-1], dict(type="ended", step=30))
        self.assertNotIn("secret", json.dumps(outputs))
        self.assertNotIn("private", json.dumps(outputs))

    @patch("benchmarks.verified.time.sleep")
    @patch("benchmarks.verified.screenshot", return_value="image")
    def test_timeout_is_neither_evaluated_nor_counted_as_fail_action(self, _, sleep):
        from unittest.mock import Mock
        judge = Mock()
        judge._get_obs.return_value = dict(screenshot=b"image")
        result = episode(judge, dict(instruction="instruction"), lambda _: None,
                         io.StringIO('{"step":0,"stop":true}\n'))
        self.assertEqual(result, dict(reward=0, status="timeout", steps=0))
        judge.step.assert_not_called()
        judge.evaluate.assert_not_called()
        sleep.assert_called_once_with(60)

    @patch("benchmarks.verified.ready_screen", return_value=b"pixels")
    @patch("benchmarks.verified.desktop")
    def test_probe_separates_control_output_from_private_capture(self, desktop, screen):
        from contextlib import redirect_stdout
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from benchmarks.verified import main
        with TemporaryDirectory() as tmp, redirect_stdout(io.StringIO()) as log:
            image = Path(tmp) / "frame"
            with patch("sys.argv", ["verified", "disk", "--probe", "--probe-output", str(image)]):
                main()
                with self.assertRaises(FileExistsError):
                    main()
            self.assertTrue(json.loads(log.getvalue())["probe"])
            self.assertEqual(image.read_bytes(), b"pixels")
            self.assertEqual(image.stat().st_mode & 0o077, 0)
