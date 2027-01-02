"""Exercise the operator boundary with no VM or live task content."""
import io
import json
import unittest
from unittest.mock import patch

from benchmarks.verified import command, episode


class OpeningAudit(unittest.TestCase):
    @staticmethod
    def confirmed():
        def event(kind, **fields):
            return dict(type=kind, id="private-id", **fields)
        return [event("pi.dispatch", name="key"), event("pi.before", permitted=True),
                dict(type="post", action="PRESS", step=0), dict(type="stepped", step=1, changed=False),
                event("pi.after", isError=False), event("pi.outcome", isError=False),
                event("tool_result", result=dict(posted=True, status="private")),
                event("tool.received"), event("tool.applied", unit_id="u")]

    def test_continuation_keeps_the_original_connection_and_receipt_boundary(self):
        from benchmarks.opening_stats import continuation
        prefix = self.confirmed()
        done = dict(type="unit.done", unit_id="u")
        call = dict(type="tool_call", id="new", name="key")
        dispatch = dict(call, type="pi.dispatch")
        other = dict(call, id="extra", name="wait")
        for tail, counts in [
                ([dict(type="tool.retired"), done, dict(type="closed"), call, dispatch], (0, 0, 0)),
                ([dict(call, type="inspect.tool_call"), done, dispatch], (0, 0, 0)),
                ([call, done], (1, 0, 0)),
                ([call, done, dict(dispatch, id="old")], (1, 0, 0)),
                ([other, call, done, dict(other, type="pi.dispatch")], (1, 1, 0)),
                ([call, other, done, dispatch], (1, 1, 1))]:
            row = continuation(prefix + tail)
            self.assertEqual((row["last_call"], row["last_dispatch"], row["last_input"]), counts)
            self.assertEqual(row["next_real_post"], 0)
            self.assertNotIn("private", str(row))
        new = [dispatch, dict(type="pi.before", id="new", permitted=True),
               dict(type="post", step=1, action="PRESS"), dict(type="stepped", step=2)]
        row = continuation(prefix + [call, done] + new)
        self.assertEqual((row["observed_inputs"], row["next_real_post"], row["last_call"]), (1, 1, None))
        self.assertEqual(continuation(prefix[:-1] + [call, prefix[-1], done])["after_ack_calls"], 0)

    def test_continuation_fails_closed_on_missing_or_mixed_proof(self):
        from benchmarks.opening_stats import continuation
        prefix = self.confirmed() + [dict(type="unit.done", unit_id="u")]
        for i in (0, 1, 3, 4, 5, 6, 7, 8, 9):
            with self.subTest(i=i), self.assertRaises(ValueError):
                continuation(prefix[:i]+prefix[i+1:])
        for index, changes in [(1, dict(permitted=False)), (6, dict(result=dict(posted=False))),
                               (8, dict(id="unrelated")), (9, dict(unit_id="different"))]:
            with self.subTest(i=index), self.assertRaises(ValueError):
                continuation(prefix[:index]+[dict(prefix[index], **changes)]+prefix[index+1:])

    def test_leading_wait_intervals_exclude_later_waits_and_model_time(self):
        from benchmarks.opening_stats import audit
        es = [{"type": "boot"}, {"type": "desktop", "ms": 100}]
        for i, (action, start, end) in enumerate([
                ("WAIT", 150, 5150), ("WAIT", 6000, 11000),
                ("PRESS", 11700, 14000), ("WAIT", 15000, 20000)]):
            es.extend([dict(type="post", action=action, ms=start, step=i),
                       dict(type="stepped", ms=end, step=i+1)])
        es.append(dict(type="result", status="timeout", ms=20500, steps=4, reward=0,
                       profile={"screenshotPolicy": "bound"}))
        row = audit(es)
        self.assertEqual(row["leading_waits"], 2)
        self.assertEqual(row["leading_wait_ms"], 10000)
        self.assertEqual(row["desktop_to_first_input_ms"], 11600)

    def test_rebind_requires_verified_prior_calls_and_fresh_proposal(self):
        from benchmarks.opening_stats import audit
        def event(kind, **data):
            return dict(type=kind, ms=1, **data)
        def view(phase):
            return event("opening.view", phase=phase, reason="pointer_requires_kind_and_point", same=True)
        events = [
            event("boot"), event("desktop"), event("ready"),
            event("tool_call", id="old"), event("unit.done"),
            event("refused", status="pointer_requires_kind_and_point"),
            event("tool_result", id="old"), view("before"), event("tool.applied", id="old"),
            event("tool.retired", id="late"), event("closed", errors=0, output_packets=0),
            view("closed"), event("ready"), view("connected"), event("opening.ready", elapsed_ms=103),
            event("tool_call", id="new"), event("unit.done"), event("pointer.checked", same=True),
            event("post", action="CLICK", step=0), event("stepped", step=1, changed=False),
            event("result", status="timeout", reward=0, steps=1, profile={"screenshotPolicy": "bound"})]
        row = audit(events)
        self.assertEqual(row["start"], "pointer")
        self.assertEqual(row["new_proposals"], 1)
        self.assertEqual(row["retired"], 1)
        self.assertEqual(row["input_steps"], 1)
        self.assertEqual(row["changed_input_steps"], 0)
        for i in (7, 8, 10, 11, 12, 13, 14, 15, 16, 17):
            with self.subTest(i=i), self.assertRaises(ValueError):
                audit(events[:i]+events[i+1:])
        events[8]["id"] = "unrelated"
        with self.assertRaisesRegex(ValueError, "Unsettled"):
            audit(events)

    def test_stale_before_replacement_does_not_count_as_recovered(self):
        from benchmarks.opening_stats import audit
        row = audit([
            {"type": "boot"}, {"type": "desktop"}, {"type": "no_call"},
            {"type": "opening.view", "phase": "before", "same": False, "reason": "idle"},
            {"type": "result", "status": "timeout", "ms": 8, "steps": 0, "reward": 0,
             "profile": {"screenshotPolicy": "bound"}}])
        self.assertEqual(row["start"], "idle")
        self.assertEqual(row["fresh_checks"], 1)
        self.assertEqual(row["renewed"], 0)
        self.assertEqual(row["posted"], 0)


class Operator(unittest.TestCase):
    @patch("benchmarks.verified.screenshot", return_value="old")
    def test_finish_verdict_is_separate_from_click_and_wait_authority(self, capture):
        from benchmarks.verified import receive_step
        from unittest.mock import Mock
        def run(*requests, enabled=True):
            stream = io.StringIO("".join(json.dumps(dict(step=1, **r))+"\n" for r in requests))
            return receive_step(Mock(), dict(step=1, jpeg="old"), output.append, stream,
                                True, True, reobserve=True, check_finish=enabled)
        output = []
        seal, stop, match = dict(view="finish"), dict(stop=True), dict(view="match")
        done, fail, wait = [dict(input=dict(action=a)) for a in ("DONE", "FAIL", "WAIT")]
        self.assertEqual(run(done, enabled=False), dict(step=1, **done))
        self.assertEqual(run(fail), dict(step=1, **fail))
        self.assertEqual(run(stop), dict(step=1, **stop))
        with self.assertRaisesRegex(ValueError, "Unregistered"):
            run(seal, done, enabled=False)
        capture.assert_not_called()
        self.assertEqual(run(seal, done), dict(step=1, **done))
        self.assertEqual(output, [dict(type="finish", step=1, same=True)])
        for prefix in ([], [match]):
            with self.assertRaisesRegex(ValueError, "Missing finish"):
                run(*prefix, done)
        for pixels in ("old", "changed"):
            capture.return_value = pixels
            self.assertEqual(run(seal, stop), dict(step=1, **stop))
            self.assertEqual(output[-1], dict(type="finish", step=1, same=pixels=="old"))
            for other in (wait, match, seal, dict(input=dict(action="CLICK", x=10, y=20)), dict(done, stop=True)):
                with self.assertRaisesRegex(ValueError, "Finish verdict"):
                    run(seal, other)
        with self.assertRaisesRegex(ValueError, "Finish verdict"):
            run(seal, done)

    @patch("benchmarks.verified.time.sleep")
    def test_typing_refusal_after_input_does_not_authorize_timeout_evaluation(self, _):
        from unittest.mock import Mock
        env = Mock()
        env._get_obs.return_value = {"screenshot": "initial"}
        env.step.return_value = ({"screenshot": "next"}, 0, False, {})
        stream = io.StringIO(
            '{"step":0,"input":{"action":"PRESS","key":"tab"}}\n'
            '{"step":1,"input":{"action":"TYPING","text":"sample"}}\n')
        with patch("benchmarks.verified.screenshot", side_effect=["initial", "next", "changed"]):
            row = episode(env, {"instruction": "task"}, lambda message: None, stream,
                          check_typing=True, timeout_audit=True)
        self.assertEqual(row, dict(reward=0, status="timeout", steps=1))
        env.step.assert_called_once()
        env.evaluate.assert_not_called()

    @patch("benchmarks.verified.time.sleep")
    def test_writer_rechecks_typing_without_consuming_a_step_on_mismatch(self, _):
        from unittest.mock import Mock
        for reads, frame, verdict in [(0, "old", True), (0, "new", False), (1, "new", False),
                                      (7, "old", True), (8, "old", None)]:
            with self.subTest(reads=reads, frame=frame):
                env, output = Mock(), []
                env._get_obs.return_value = {"screenshot":"initial"}
                env.step.return_value = ({}, 0, True, {})
                env.evaluate.return_value = 0
                text = '{"step":0,"input":{"action":"TYPING","text":"sample"}}\n'
                stream = io.StringIO('{"step":0,"view":"match"}\n' * reads + text)
                images = ["old"]*(1+reads) + [frame]
                with patch("benchmarks.verified.screenshot", side_effect=images):
                    result = episode(env, {"instruction":"task"}, output.append, stream,
                                     check_pointer=bool(reads), check_typing=True)
                self.assertEqual(env.controller.get_screenshot.call_count, min(reads+1, 8))
                self.assertEqual(output[1+reads], dict(type="typing.checked", step=0, same=verdict))
                if verdict:
                    env.step.assert_called_once_with({"action_type":"TYPING","parameters":{"text":"sample"}}, 2)
                    self.assertEqual(result["steps"], 1)
                else:
                    env.step.assert_not_called()
                    env.evaluate.assert_not_called()
                    self.assertEqual(result, dict(status="timeout", reward=0, steps=0))
                self.assertNotIn("sample", str(output))

    @patch("benchmarks.verified.time.sleep")
    def test_unknown_or_failed_typing_check_never_submits(self, _):
        from unittest.mock import Mock
        for failure in ("capture", "ack"):
            env = Mock()
            env._get_obs.return_value = {"screenshot":"initial"}
            stream = io.StringIO('{"step":0,"input":{"action":"TYPING","text":"text"}}')
            def deliver(row):
                if row["type"] == "typing.checked":
                    raise OSError("unavailable")
            with patch("benchmarks.verified.screenshot", side_effect=[
                    "old", OSError("capture") if failure == "capture" else "old"]):
                with self.assertRaises(OSError):
                    episode(env, {"instruction":"task"}, deliver, stream, check_typing=True)
            env.step.assert_not_called()
            env.evaluate.assert_not_called()

    @patch("benchmarks.verified.time.sleep")
    @patch("benchmarks.verified.screenshot", return_value="image")
    def test_timeout_audit_cannot_advance_inform_or_score_the_actor(self, _, sleep):
        from unittest.mock import Mock, call
        from benchmarks.osworld import results
        for value, expected in [(1, 1), (0, 0), (.25, .25), (float("nan"), "error"),
                                (2, "error"), (RuntimeError("private"), "error")]:
            judge, phases, sent = Mock(), [], []
            judge._get_obs.return_value = dict(screenshot=b"image")
            judge.step.return_value = (dict(screenshot=b"next"), 0, False, {})
            judge.evaluate.side_effect = [value]
            sleep.reset_mock()
            stream = io.StringIO('{"step":0,"input":{"action":"PRESS","key":"tab"}}\n{"step":1,"stop":true}\n')
            row = episode(judge, dict(instruction="test"), sent.append, stream, mark=phases.append, timeout_audit=True)
            self.assertEqual(row, dict(reward=0, steps=1, status="timeout", timeout_check=expected))
            self.assertEqual(phases, ["setup", "interaction", "settlement", "evaluation"])
            self.assertEqual(sleep.call_args_list, [call(60), call(20)])
            self.assertEqual([msg["type"] for msg in sent], ["observation", "observation"])
            self.assertNotIn("timeout_check", json.dumps(sent))
            judge.step.assert_called_once()
            judge.evaluate.assert_called_once_with()
            row.update(domain="app", id="test", guest_network="internal", profile={"timeoutAudit": True})
            score = results({"app": ["test"]}, [row])
            self.assertEqual((score["strict"], score["mean_reward"], score["fully_evaluated"]), (0, 0, False))
            for change in [dict(status="evaluated"), dict(steps=0), dict(reward=1), dict(profile={}),
                           dict(guest_network="user"), dict(timeout_check=True), dict(timeout_check="private")]:
                with self.assertRaises(ValueError):
                    results({"app": ["test"]}, [{**row, **change}])

    @patch("benchmarks.verified.time.sleep")
    @patch("benchmarks.verified.screenshot", return_value="image")
    def test_timeout_audit_needs_real_input_and_a_final_unambiguous_stop(self, *_):
        from unittest.mock import Mock
        press = '{"step":0,"input":{"action":"PRESS","key":"tab"}}\n'
        wait = '{"step":0,"input":{"action":"WAIT"}}\n'
        stop = '{"step":1,"stop":true}\n'
        for enabled, body, error in [(False, press + stop, None), (True, wait + stop, None),
                                     (True, '{"step":0,"stop":true}\n', None),
                                     (True, press, EOFError), (True, press + stop + stop, ValueError),
                                     (True, press + '{"step":1,"stop":true,"input":{}}', ValueError)]:
            judge = Mock()
            judge._get_obs.return_value = dict(screenshot=b"image")
            judge.step.return_value = (dict(screenshot=b"next"), 0, False, {})
            def run():
                return episode(judge, dict(instruction="test"), lambda _: None, io.StringIO(body),
                               timeout_audit=enabled)
            if error:
                with self.assertRaises(error):
                    run()
            else:
                self.assertNotIn("timeout_check", run())
            judge.evaluate.assert_not_called()

    def test_timeout_audit_rejects_external_guest_and_probe(self):
        from contextlib import redirect_stderr
        from benchmarks.verified import main
        for flags in [["--case", "app/id"], ["--isolated", "--probe"]]:
            with patch("sys.argv", ["operator", "disk", "--timeout-audit", *flags]), \
                    redirect_stderr(io.StringIO()) as log, self.assertRaises(SystemExit):
                main()
            self.assertIn("requires an isolated assignment", log.getvalue())

    @patch("benchmarks.verified.screenshot", side_effect=["actor", "changed"])
    @patch("benchmarks.verified.time.sleep")
    def test_changed_pointer_context_supplies_only_a_verdict_and_cannot_post(self, _, capture):
        from unittest.mock import Mock
        judge = Mock()
        judge._get_obs.return_value = {"screenshot":"original"}
        output = []
        stream = io.StringIO('{"step":0,"view":"match"}\n{"step":0,"input":{"action":"CLICK","x":9,"y":7}}\n')
        with self.assertRaisesRegex(ValueError, "Stale observation"):
            episode(judge, {"instruction":"test"}, output.append, stream, check_pointer=True)
        judge.step.assert_not_called()
        judge.evaluate.assert_not_called()
        self.assertEqual(capture.call_count, 2)
        self.assertEqual(output[-1], {"type":"match", "step":0, "same":False})

    @patch("benchmarks.verified.screenshot", return_value="changed")
    def test_failed_match_cannot_be_rechecked_or_replaced_by_a_key(self, _):
        from benchmarks.verified import receive_step
        from unittest.mock import Mock
        def after_mismatch(**fields):
            stream = io.StringIO('{"step":0,"view":"match"}\n' + json.dumps(dict(step=0, **fields)))
            return receive_step(Mock(), dict(step=0, jpeg="before"), lambda _: None, stream, True, True)
        for action in [dict(view="match"), dict(input={"action":"PRESS"}), dict(stop=True, view="png")]:
            with self.assertRaisesRegex(ValueError, "Stale observation"):
                after_mismatch(**action)
        self.assertEqual(after_mismatch(stop=True), dict(step=0, stop=True))

    @patch("benchmarks.verified.screenshot", return_value="new")
    def test_passive_refresh_requires_the_opt_in_verdict_and_exact_wait(self, _):
        from benchmarks.verified import receive_step
        from unittest.mock import Mock
        def sequence(enabled, **second):
            requests = [dict(step=3, view="match"), dict(step=3, **second)]
            stream = io.StringIO("".join(json.dumps(e)+"\n" for e in requests))
            output = []
            request = receive_step(Mock(), dict(step=3, jpeg="old"), output.append, stream, True, True,
                                   reobserve=enabled)
            self.assertEqual(output, [dict(type="match", step=3, same=False)])
            return request
        wait = dict(action="WAIT")
        with self.assertRaisesRegex(ValueError, "Stale observation"):
            sequence(False, input=wait)
        self.assertEqual(sequence(True, input=wait), dict(step=3, input=wait, refreshed=True))
        self.assertEqual(sequence(True, stop=True), dict(step=3, stop=True))
        for wrong in [dict(input=wait, stop=False), dict(input=dict(wait, x=1)),
                      dict(input=dict(action="TYPING", text="x")), dict(input=dict(action="DONE")),
                      dict(view="match"), dict(view="png"), dict(input=dict(action="CLICK", x=1, y=1))]:
            with self.assertRaisesRegex(ValueError, "Stale observation"):
                sequence(True, **wrong)

    @patch("benchmarks.verified.time.sleep")
    @patch("benchmarks.verified.screenshot", side_effect=["old", "changed", "after_wait", "after_wait"])
    def test_refresh_costs_an_upstream_step_and_a_new_pointer_check(self, capture, _):
        from unittest.mock import Mock, call
        judge, output = Mock(), []
        judge._get_obs.return_value = {"screenshot": b"img"}
        judge.step.side_effect = [({"screenshot": b"new"}, 0, False, {}), ({}, 0, True, {})]
        judge.evaluate.return_value = 0
        commands = [dict(step=0, view="match"), dict(step=0, input=dict(action="WAIT")),
                    dict(step=1, view="match"), dict(step=1, input=dict(action="CLICK", x=300, y=400))]
        def play():
            return episode(judge, dict(instruction="task"), output.append,
                           io.StringIO("".join(json.dumps(e)+"\n" for e in commands)), check_pointer=True, reobserve=True)
        self.assertEqual(play(), dict(status="evaluated", steps=2, reward=0))
        self.assertEqual(judge.step.call_args_list, [call("WAIT", 2),
            call(dict(action_type="CLICK", parameters=dict(x=300, y=400)), 2)])
        self.assertEqual([e.get("jpeg") for e in output if e["type"] == "observation"], ["old","after_wait"])
        commands[-1] = dict(step=1, input=dict(action="WAIT"))
        judge.reset_mock()
        judge.step.side_effect = [({"screenshot": b"new"}, 0, False, {})]
        capture.side_effect = ["old", "changed", "after_wait", "different"]
        with self.assertRaisesRegex(ValueError, "Stale observation"):
            play()
        judge.step.assert_called_once_with("WAIT", 2)
        commands[2:] = [dict(step=1, input=dict(action="CLICK", x=300, y=400))]
        judge.reset_mock()
        judge.step.side_effect = [({"screenshot": b"new"}, 0, False, {})]
        capture.side_effect = ["old", "changed", "after_wait"]
        with self.assertRaisesRegex(ValueError, "Missing pointer"):
            play()
        judge.step.assert_called_once_with("WAIT", 2)
        judge.evaluate.assert_not_called()

    def test_locator_conversion_and_view_check_are_scoped_to_one_observation(self):
        from benchmarks.verified import receive_step
        from unittest.mock import Mock
        judge, output = Mock(), []
        msg = dict(jpeg="original", step=0, instruction="private")
        lines = ['{"step":0,"view":"png"}', '{"step":0,"view":"match"}',
                 '{"step":0,"input":{"action":"CLICK","x":9,"y":7}}']
        with patch("benchmarks.verified.locator_png", return_value="converted") as encode, \
             patch("benchmarks.verified.screenshot", return_value="original"):
            received = receive_step(judge, msg, output.append, io.StringIO("\n".join(lines)), True, True)
            encode.assert_called_once_with("original")
            self.assertEqual(received, json.loads(lines[-1]))
            self.assertEqual(output, [dict(type="png", step=0, png="converted"),dict(type="match", step=0, same=True)])
            for commands, check, locator in [(lines, False, False),(lines, True, False),
                    (lines[-1:], True, True),([lines[1]]*10, True, False),
                    (['{"step":1,"view":"match"}'],True,True)]:
                with self.assertRaises(ValueError):
                    receive_step(judge, msg, output.append, io.StringIO("\n".join(commands)), check, locator)
        judge.step.assert_not_called()

    def test_internal_guest_requires_exclusive_unpublished_network(self):
        from types import SimpleNamespace
        from unittest.mock import Mock
        from benchmarks.verified import private_endpoint
        import os
        network = Mock(id="bridge")
        network.attrs = {"Internal":True, "Containers":{"guest":{}}}
        link = dict(NetworkID="bridge", IPAddress="192.168.120.5")
        settings = dict(Networks={"bridge":link}, Ports={"5000/tcp":None})
        provider = SimpleNamespace(container=Mock(id="guest", attrs={"NetworkSettings":settings}))
        with patch.dict(os.environ):
            private_endpoint(provider, network)
            self.assertEqual(provider.server_host, link["IPAddress"])
            self.assertEqual(provider.server_port, 5000)
            self.assertIn(provider.server_host, os.environ["no_proxy"].split(","))
            for target, override in [
                (network.attrs, dict(Internal=False)),
                (network.attrs, dict(Containers={"guest":{}, "unrelated":{}})),
                (settings, dict(Networks={"other":link, "bridge":link})),
                (settings, dict(Ports={"5000/tcp":[{"HostPort":"5000"}]})),
                (link, dict(NetworkID="other")), (link, dict(IPAddress="127.0.0.1"))
            ]:
                with patch.dict(target, override), self.assertRaises(RuntimeError):
                    private_endpoint(provider, network)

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
        phases = []
        result = episode(judge, dict(instruction="instruction",evaluator="secret"), outputs.append, inputs,
                         mark=phases.append)
        self.assertEqual(phases, ["setup", "interaction", "settlement", "evaluation"])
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
        phases = []
        result = episode(judge, dict(instruction="instruction"), lambda _: None,
                         io.StringIO('{"step":0,"stop":true}\n'), mark=phases.append)
        self.assertEqual(phases, ["setup", "interaction"])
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


class Diagnostics(unittest.TestCase):
    def test_finish_conflict_windows_require_consumption_and_explicit_empty_decisions(self):
        from benchmarks.verified_stats import finish_feedback
        marker = dict(type="input.rejected", name="finish", reason="conflicting_actions", id="f")
        receipt = dict(type="tool.applied", id="f", unit_id="u")
        start = [marker, dict(type="unit.done", unit_id="previous"), receipt]
        idle = [dict(type="unit.done", unit_id="u"), dict(type="no_call")]
        close = [dict(type="closed")]
        self.assertEqual(finish_feedback([marker] + idle * 3)["finish_conflict_units"], 0)
        self.assertEqual(finish_feedback([marker] + close + [receipt] + idle * 3)["finish_conflict_units"], 0)
        events = start + idle * 3 + close + start + idle + close + idle * 2
        events += start + [dict(type="tool_call")] + idle[:1] + close
        events += start + idle + [dict(type="argument.rejected")] + idle + close
        events += start + idle[:1] + close + start + idle * 2
        self.assertEqual(finish_feedback(events), dict(finish_conflict_units=6, finish_next_proposal=2,
                                                     finish_three_idle=1, finish_incomplete=3))

    def test_hidden_keys_never_become_repetition_claims(self):
        from benchmarks.verified_stats import key_evidence
        posts = [dict(action=k, key="private") for k in ("PRESS", "PRESS", "WAIT", "PRESS", "PRESS", "PRESS")]
        steps = [dict(changed=c) for c in (False, False, False, True, False, None)]
        row = key_evidence(posts, steps, [], False)
        self.assertEqual((row["presses"], row["press_changed"], row["press_unchanged"], row["press_unknown"]),
                         (5, 1, 3, 1))
        self.assertEqual(row["longest_flat_press_run"], 2)
        self.assertIsNone(row["adjacent_same"])
        self.assertIsNone(row["key_prompts"])
        effects = [dict(relation=r, unchanged=c, review=i == 1, prompt=False)
                   for i, (r, c) in enumerate(zip(("first", "same", "first", "different"), (True, True, False, True)))]
        measured = key_evidence(posts, steps, effects, True)
        self.assertEqual((measured["adjacent_same"], measured["adjacent_different"]), (1, 1))
        self.assertEqual((measured["eligible_reviews"], measured["key_prompts"]), (1, 0))
        self.assertNotIn("private", str(measured))
        with self.assertRaises(ValueError):
            key_evidence(posts, steps, effects[:-1], True)

    def test_wait_batches_separate_new_proposals_from_actual_input(self):
        from benchmarks.verified_stats import batch_evidence

        def wait(extra):
            return [dict(type="tool_call", name="wait", id="a"),
                    dict(type="tool_call", name=extra, id="b", args="private text"),
                    dict(type="unit.done"), dict(type="post", action="WAIT"),
                    dict(type="tool_result", id="a", result=dict(posted=True)),
                    dict(type="tool_result", id="b", result=dict(posted=False, status="one_action_per_step"))]

        events = wait("key") + wait("type") + [dict(type="unit.done"),
                  dict(type="tool_call", name="pointer", id="c"), dict(type="unit.done"),
                  dict(type="post", action="CLICK")] + wait("finish")
        row = batch_evidence(events)
        self.assertEqual(row, dict(single_step_refusals=3, waits_with_input=2,
                                   next_unit_proposed_input=1, next_post_input=1,
                                   next_post_wait=1, next_post_stop_or_none=0, next_unit_input_then_wait=1))
        self.assertNotIn("private", str(row))
        separate = wait("pointer")
        separate[-1]["result"]["status"] = "wait_must_be_alone_reassess_next_screen"
        self.assertEqual(batch_evidence(separate), batch_evidence(wait("pointer")))
        ended = batch_evidence(wait("type") + [dict(type="tool.retired", name="type")])
        self.assertEqual(ended["next_post_stop_or_none"], 1)
        self.assertEqual(ended["next_unit_proposed_input"], 0)
        resumed = batch_evidence(wait("scroll") + [dict(type="closed")] + wait("click"))
        self.assertEqual(resumed["next_unit_proposed_input"], 0)
        self.assertEqual(resumed["next_post_wait"], 1)
        with self.assertRaises(ValueError):
            batch_evidence([dict(type="post", action="WAIT")])

    def test_last_decision_distinguishes_refusal_reminder_and_drain(self):
        from benchmarks.verified_stats import stop_evidence
        idle = dict(type="no_call")
        tail = [idle, dict(type="idle.review"), idle]
        self.assertEqual(stop_evidence(tail)["stop_marker"], "reminder_at_close")
        self.assertEqual(stop_evidence(tail+[idle])["stop_marker"], "idle_only")
        self.assertEqual(stop_evidence(tail+[dict(type="decision.limit")])["stop_marker"], "decision.limit")
        tail.extend([dict(type="refused", status="pointer_requires_kind_and_point"),
                     dict(type="tool.applied"), dict(type="tool.retired"), dict(type="closed")])
        self.assertEqual(stop_evidence(tail)["stop_marker"], "pointer_format")
        tail.append(dict(type="refused", status="private contents"))
        self.assertEqual(stop_evidence(tail)["stop_marker"], "other_refusal")

    def test_followup_budget_matches_the_observation_and_stale_stops(self):
        from benchmarks.verified_stats import stop_evidence
        check = dict(type="decision.followup", same=True, step=0)
        post = dict(type="post", step=0)
        event = stop_evidence([check, post, dict(type="refused", status="scene_changed")])
        self.assertEqual(event, dict(followup_checked=1, followup_matched=1, followup_posted=1,
                                     stop_marker="scene_changed"))
        for bad in [[check, check], [dict(check, same=False), post], [check, post, post]]:
            with self.assertRaises(ValueError):
                stop_evidence(bad)

    def test_slow_evaluation_is_separate_from_the_action_clock(self):
        from benchmarks.verified import OperatorClock
        from benchmarks.verified_stats import summarize
        ticks = [10, 110, 430, 20430, 122430, 123430]
        with patch("benchmarks.verified.time.monotonic_ns", side_effect=[t*1_000_000 for t in ticks]):
            clock = OperatorClock()
            for phase in ("setup", "interaction", "settlement", "evaluation", "cleanup"):
                clock.end(phase)
        events = [dict(type="boot"), dict(type="desktop", ms=500),
                  dict(type="closed", ms=890, output_packets=0),
                  dict(type="result", status="evaluated", steps=0, reward=0, ms=123900,
                       profile=dict(screenshotPolicy="bound"))]
        before = summarize(events, flow=True)
        self.assertIsNone(before["operator_evaluation_ms"])
        events[-1]["operator_ms"] = clock.ms
        row = summarize(events, flow=True)
        self.assertEqual((row["operator_setup_ms"], row["operator_interaction_ms"],
                          row["operator_settlement_ms"], row["operator_evaluation_ms"],
                          row["operator_cleanup_ms"]), (100, 320, 20000, 102000, 1000))
        self.assertEqual((row["desktop_to_closed_ms"], row["closed_to_result_ms"]), (390,123010))
        clock.ms["cleanup"] = -1
        with self.assertRaisesRegex(ValueError, "Invalid operator phase"):
            summarize(events, flow=True)
        events[-1]["status"] = "timeout"
        events[-1]["operator_ms"] = dict(setup=1, interaction=1, cleanup=2)
        self.assertIsNone(summarize(events, flow=True)["operator_settlement_ms"])
        events[-1].update(timeout_check=0, operator_ms={**clock.ms, "cleanup": 1})
        self.assertEqual(summarize(events, flow=True)["operator_evaluation_ms"], 102000)
        del events[-1]["timeout_check"]
        with self.assertRaisesRegex(ValueError, "Invalid operator phase"):
            summarize(events, flow=True)

    def test_receipt_flow_distinguishes_units_from_calls_and_drain(self):
        from benchmarks.verified_stats import receipt_flow

        def receipt(call, unit, posted):
            return [dict(type="tool_result", id=call, result=dict(posted=posted)),
                    dict(type="tool.applied", id=call, unit_id=unit)]

        rows = receipt_flow([
            *receipt("private-a", "u0", True), *receipt("private-b", "u0", False),
            dict(type="tool_call"), dict(type="tool_call"), dict(type="unit.done", unit_id="u0"),
            dict(type="post", action="PRESS"), dict(type="unit.done", unit_id="u1"),
            dict(type="post", action="WAIT"), *receipt("c", "u2", False),
            dict(type="tool.retired"), dict(type="unit.done", unit_id="u2"),
            dict(type="tool_result", id="private-a", result=dict(posted=True)), dict(type="closed"),
            dict(type="tool.applied", id="private-a", unit_id="u0"), dict(type="argument.rejected"),
            dict(type="unit.done", unit_id="u0"), dict(type="no_call"),
            *receipt("d", "u1", True), dict(type="unit.done", unit_id="u1"), dict(type="no_call"),
            dict(type="inspect.tool.applied", id="other", unit_id="u2"), dict(type="closed")])
        self.assertNotIn("private", str(rows))
        r = {row["receipt"]: row for row in rows}
        self.assertEqual(r["mixed"], dict(receipt="mixed", units=1, receipts=2, proposed=1, retired=0,
                                          unmarked=0, input=1, wait=0, terminal=0, no_candidate=0))
        self.assertEqual(r["refused"]["retired"], 1)
        self.assertEqual(r["refused"]["no_candidate"], 0)
        self.assertEqual(r["posted"]["no_candidate"], 1)
        self.assertEqual(r["posted"]["unmarked"], 1)
        self.assertEqual(r["other"]["proposed"], 1)
        self.assertEqual(r["other"]["no_candidate"], 1)

    def test_receipt_flow_keeps_empty_trials_and_rejects_missing_boundaries(self):
        from benchmarks.verified_stats import receipt_flow

        self.assertEqual(receipt_flow([])[0]["receipt"], "none")
        for end in ([], [dict(type="closed")]):
            with self.assertRaises(ValueError):
                receipt_flow([dict(type="tool.applied", unit_id="missing"), *end])
        with self.assertRaises(ValueError):
            receipt_flow([dict(type="tool.applied")])

    def test_refresh_progress_excludes_wait_terminal_and_unconfirmed_steps(self):
        from benchmarks.verified_stats import refresh_flow
        stale = [dict(type="pointer.checked", step=1, same=False),
                 dict(type="refused", step=1, status="scene_changed"),
                 dict(type="reobserve.offered", step=1, ms=100)]
        wait = dict(type="post", action="WAIT", step=1)
        stop = dict(type="reobserve.stopped", step=1)
        confirm = dict(type="reobserve.wait", step=1)
        new = dict(type="post", step=2, action="PRESS", ms=500)
        actual = stale+[wait, confirm]
        self.assertEqual(refresh_flow(actual+[new]), dict(refresh_offers=1, refresh_stops=0,
            refresh_waits=1, refresh_resumed=1, refresh_to_input_ms=400))
        self.assertEqual(refresh_flow(stale+[stop])["refresh_stops"], 1)
        self.assertEqual(refresh_flow(stale+[wait])["refresh_waits"], 0)
        for action in ("WAIT", "DONE", "FAIL"):
            self.assertIsNone(refresh_flow(actual+[dict(new, action=action)])["refresh_to_input_ms"])
        for wrong in [stale[1:], stale*2, stale+[new], stale+[stop, wait], stale+[wait, new],
                      stale+[confirm], actual+[confirm], actual+[dict(new, step=1)]]:
            with self.assertRaises(ValueError):
                refresh_flow(wrong)

    def test_candidate_gaps_bind_to_matching_units_only(self):
        from benchmarks.verified_stats import decision_flow

        def window(index, posted=(), candidate=False):
            events = []
            for i, value in enumerate(posted):
                call = f"private-{index}-{i}"
                events.extend([dict(type="tool_result", id=call, result=dict(posted=value)),
                               dict(type="tool.applied", id=call, unit_id=index)])
            if candidate:
                events.append(dict(type="argument.rejected"))
            return events + [dict(type="unit.done", unit_id=index), dict(type="no_call")]

        events = [*window("u0"), *window("u1", [True]), *window("u2", [False]),
                  *window("u3", [True, False]), *window("u4"), *window("u5", [None]),
                  *window("u6", [True], True),
                  dict(type="tool_result", id="private", result=dict(posted=True)),
                  dict(type="tool.applied", id="private", unit_id="u8"), *window("u7"),
                  dict(type="closed"), dict(type="inspect.tool.applied", id="private", unit_id="u8"),
                  *window("u8"), dict(type="unit.done", unit_id="drain")]
        flow = decision_flow(events)
        self.assertEqual({k:v for k, v in flow.items() if k.startswith("idle_")}, dict(
            idle_cold=2, idle_posted=1, idle_refused=1, idle_mixed=1, idle_proposal=1, idle_other=3))
        self.assertNotIn("private", str(flow))

    def test_handoff_coverage_counts_only_confirmed_prior_actions(self):
        from benchmarks.verified_stats import handoff_evidence
        events = [dict(type="focus.read", step=0), dict(type="focus.intent_changed")]
        for i, action in enumerate(["TYPING"] + ["WAIT"] * 5 + ["TYPING"], 1):
            events.extend([dict(type="post", action=action), dict(type="stepped", step=i),
                           dict(type="focus.read", step=i, role="private")])
        self.assertIsNone(handoff_evidence(events)["redirects_blocked"])
        events.append(dict(type="result", profile=dict(stepHistory=True)))
        self.assertEqual(handoff_evidence(events), dict(reviews_beyond_recent=2,
                         reviews_without_prior_typing_label=1, redirects_blocked=1))
        with self.assertRaisesRegex(ValueError, "Unmatched focus"):
            handoff_evidence(events + [dict(type="post", action="PRESS"), dict(type="focus.read", step=7)])

    def test_optional_flow_audit_preserves_original_schema_and_hides_coordinates(self):
        from benchmarks.verified_stats import summarize
        events = [dict(type="boot"), dict(type="pointer.checked", same=True),
                  dict(type="locator.result", point=[917, 843]), dict(type="locator.result", point=None),
                  dict(type="pointer.checked", same=False),
                  dict(type="result", status="timeout", steps=0, reward=0, ms=450,
                       profile=dict(screenshotPolicy="bound"))]
        self.assertNotIn("view_checks", summarize(iter(events)))
        row = summarize(iter(events), flow=True)
        self.assertEqual((row["view_checks"], row["view_mismatches"],
                          row["locator_replies"], row["locator_no_point"]), (2, 1, 2, 1))
        self.assertNotIn("917", str(row))

    def test_writer_audit_requires_ordered_checks_and_keeps_legacy_columns(self):
        from benchmarks.verified_stats import summarize
        boot = dict(type="boot", checkTyping=True)
        check = dict(type="typing.checked", step=0, status="matched")
        post = dict(type="post", step=0, ms=10, action="TYPING")
        step = dict(type="stepped", step=1, ms=20)
        end = dict(type="result", status="timeout", steps=1, reward=0, ms=100,
                   profile=dict(screenshotPolicy="bound"))
        legacy = summarize([dict(type="boot"), post, step, end], flow=True, stops=True)
        with self.assertRaises(ValueError):
            summarize([dict(type="boot"), check, post, step, end])
        self.assertIsNone(legacy["typing_checks"])
        for status in ("scene_changed", "view_limit"):
            blocked = dict(check, step=1, status=status)
            rows = [boot, check, post, step, dict(type="focus.read", step=1, role="unavailable"),
                    dict(type="focus.read", step=1, role="none"), dict(type="focus.deferred", step=1),
                    blocked, end]
            row = summarize(iter(rows), flow=True, stops=True)
            self.assertEqual(list(legacy), list(row))
            self.assertEqual(row["stop_marker"], "typing_" + status)
            self.assertEqual([row[k] for k in ("typing_posts", "typing_checks", "typing_withheld",
                              "focus_unavailable", "focus_abstentions", "focus_deferred")], [1, 2, 1, 1, 1, 1])
        for wrong in ([post, step, end], [post, check, step, end], [check, check, post, step, end],
                      [dict(check, step=1), post, step, end],
                      [check, dict(post, action="WAIT"), step, end],
                      [dict(check, status="scene_changed"), post, step, end],
                      [check, post, step, blocked, dict(end, status="evaluated")],
                      [check, post, step, blocked, dict(end, reward=1)],
                      [check, post, step, dict(check, step=1), end]):
            with self.assertRaises(ValueError):
                summarize([boot, *wrong])

    def test_wait_and_finish_do_not_advance_the_input_clock(self):
        from benchmarks.verified_stats import summarize
        events = [dict(type="boot"), dict(type="desktop", ms=100)]
        for i, action in enumerate(("WAIT", "CLICK", "PRESS", "DONE")):
            events.extend([dict(type="post", step=i, action=action, ms=200+100*i),
                           dict(type="stepped", step=i+1, changed=i in (0, 2), ms=250+100*i)])
        events.append(dict(type="result", status="evaluated", steps=4, reward=0, ms=720,
                           profile=dict(screenshotPolicy="bound")))
        row = summarize(events)
        self.assertEqual((row["waits"], row["terminal_posts"], row["input_steps"], row["changed_input_steps"]),
                         (1, 1, 2, 1))
        self.assertEqual((row["desktop_to_first_post_ms"], row["desktop_to_first_input_ms"],
                          row["desktop_to_changed_input_obs_ms"]), (100, 200, 350))
        self.assertIsNone(row["final_no_candidate"])
        events[3]["step"] = 2
        with self.assertRaises(ValueError):
            summarize(events)

    def test_receipt_order_resets_between_contexts_and_excludes_inspection(self):
        from benchmarks.verified_stats import summarize
        batch = [dict(type="tool_call", id="private-first"), dict(type="argument.rejected", id="other")]
        later = dict(type="tool_result", id="other")
        first = dict(type="tool_result", id="private-first")
        unit = dict(type="unit.done")
        row = summarize([dict(type="boot"), *batch, later, unit, first,
                         dict(type="tool_call", id="unfinished"), dict(type="closed", output_packets=0),
                         *batch, unit, first, later, dict(type="inspect.tool_result", id="other"),
                         dict(type="result", status="timeout", steps=0, ms=200, reward=0,
                              profile=dict(screenshotPolicy="bound"))])
        self.assertEqual((row["multi_call_units"], row["results"], row["early_results"],
                          row["overtaking_results"]), (2, 4, 1, 1))
        self.assertNotIn("private", str(row))

    def test_timeout_diagnostics_do_not_count_a_wait_or_an_unconfirmed_write_as_input(self):
        from benchmarks.verified_stats import summarize
        events = [dict(type="boot"), dict(type="desktop", ms=5), dict(type="no_call", step=0),
                  dict(type="post", step=0, action="WAIT", ms=20),
                  dict(type="stepped", step=1, changed=True, ms=30),
                  dict(type="refused", step=1, status="pointer_requires_kind_and_point"),
                  dict(type="argument.rejected"), dict(type="no_call", step=1)]
        end = dict(type="result", status="timeout", steps=1, ms=50, reward=0, profile=dict(screenshotPolicy="bound"))
        data = summarize(events + [end])
        self.assertEqual((data["no_candidate"], data["malformed"], data["pointer_kind_refusals"]), (2, 1, 1))
        self.assertEqual((data["final_no_candidate"], data["final_refusals"]), (1, 1))
        self.assertIsNone(data["desktop_to_first_input_ms"])
        events.append(dict(type="post", step=1, action="CLICK", ms=48))
        data = summarize(events + [dict(end, status="error")])
        self.assertEqual(data["input_steps"], 0)
        self.assertIsNone(data["desktop_to_changed_input_obs_ms"])

    def test_serial_sessions_and_private_columns(self):
        from benchmarks.verified_stats import summarize
        events = [
            dict(type="boot"), dict(type="desktop", audit=True, ms=100),
            dict(type="post", action="HOTKEY", step=0, ms=200, shortcut="private combination"),
            dict(type="stepped", step=1, ms=1000, changed=True),
            dict(type="closed", output_packets=1), dict(type="inspect.closed", output_packets=2),
            dict(type="focus.read", role="private role"), dict(type="inspect.tool.applied"),
            dict(type="post", action="TYPING", step=1, ms=1900, text="private payload"),
            dict(type="stepped", step=2, ms=3000), dict(type="closed", output_packets=3),
            dict(type="result", status="evaluated", steps=2, reward=0, ms=3100, profile=dict(screenshotPolicy="bound"))]
        data = summarize(events)
        self.assertNotIn("private", json.dumps(data))
        self.assertEqual((data["desktop_to_first_post_ms"], data["next_post_p95_ms"]), (100, 900))
        self.assertEqual((data["actor_contexts"], data["read_contexts"], data["output_packets"]), (2, 1, 6))
        self.assertEqual((data["applied"], data["inspection_receipts"], data["typing_posts"]), (0, 1, 1))
        with self.assertRaises(ValueError):
            summarize(events[:-1])
        events[8]["step"] = 2
        with self.assertRaises(ValueError):
            summarize(events)

    def test_timeout_and_error_remain_visible(self):
        from benchmarks.verified_stats import summarize
        for status in ("timeout", "error"):
            row = summarize([dict(type="boot"), dict(type="result", status=status, ms=12, reward=0, steps=0,
                                                    profile=dict(screenshotPolicy="slots"))])
            self.assertIsNone(row["desktop_to_first_post_ms"])
            self.assertIsNone(row["next_post_p95_ms"])
            self.assertIsNone(row["output_packets"])
            self.assertEqual(row["status"], status)
