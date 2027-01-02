import unittest
from types import SimpleNamespace

from split_web import BoundarySocket, Split, CONTROL


class Samples(list):
    def copy(self):
        return Samples(self)

    def __setitem__(self, key, value):
        super().__setitem__(key, [0] * len(self[key]) if value == 0 else value)


class Lane:
    def __init__(self, prompt):
        self.prompt = prompt
        self.blocks = []
        self.closed = False
        self.requests = []

    def step(self, audio, *, prefix=''):
        self.blocks.append((audio.copy(), prefix))
        return dict(state='response', text='ignored', delegations=self.requests)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.closed = True


class Model:
    def __init__(self):
        self.sessions = []

    def new_duplex_session(self, tokenizer, *, system_prompt):
        self.sessions.append(Lane(system_prompt))
        return self.sessions[-1]


class Tests(unittest.IsolatedAsyncioTestCase):
    def test_endpoint_flush_is_bounded_and_private(self):
        from split_web import QUERY
        from unittest.mock import Mock
        def reply(content=None, state='response', errors=None):
            return dict(state=state, delegations=[] if not content else [dict(content=content)],
                        protocol_errors=errors or [])

        for events, count, valid in [
                ([reply('ready')], 0, True),
                ([reply(), reply('one')], 1, True),
                ([reply(), reply(), reply('two')], 2, True),
                ([reply(), reply(), reply()], 2, False),
                ([reply(), reply(errors=['invalid'])], 1, False)]:
            with Split(Model(), None, {}, 'gui', feedback=True, aligned=True,
                       amend=True, drain=True) as s:
                s.mark(0, 0)
                block = Samples([1]*6400)
                s.step(block)
                self.assertEqual(len(s.control.blocks), 1)
                s.quiet(1, 0)
                step = Mock(side_effect=events)
                s.control.step = step
                s.step(block)
                event = s.events[1]['control']
                self.assertEqual(event.get('tail', 0), count)
                self.assertEqual(bool(event['delegations']), valid)
                self.assertEqual(bool(event['protocol_errors']), not valid)
                self.assertIsNone(s.control)
                self.assertEqual(step.call_args_list[0].kwargs, dict(prefix=QUERY))
                self.assertEqual(step.call_args_list[0].args[0], [1]*6400)
                self.assertEqual(step.call_count, count+1)
                for call in step.call_args_list[1:]:
                    self.assertFalse(call.kwargs)
                    self.assertEqual(call.args[0], [0]*6400)
                s.step(block)
                self.assertEqual(len(s.voice.blocks), 3)
                self.assertTrue(all(v == [1]*6400 for v,_ in s.voice.blocks))

    def test_opening_is_not_a_speaker_or_control_prompt(self):
        from unittest.mock import patch
        model = Model()
        with patch('literal_prompt.initial', return_value='initial only') as init:
            with Split(model, None, {}, 'gui', feedback=True, aligned=True,
                       amend=True, opening='quote') as s:
                s.mark(0, 0)
                s.step(Samples([0]*6400))
                init.assert_called_once_with('gui', 'quote')
                self.assertEqual([x.prompt for x in model.sessions], [None, 'initial only', 'gui'])

    def test_no_control_cache_reuse_or_premature_second_boundary(self):
        model = Model()
        with Split(model, None, {}, 'gui', feedback=True, aligned=True, amend=True) as s:
            model.sessions[1].requests = [dict(content="goal")]
            s.mark(0, 0)
            s.quiet(0, 0)
            s.step(Samples([0]*6400))
            with self.assertRaises(ValueError):
                s.mark(1, 0)
            model.sessions[2].requests = [dict(content="change")]
            s.step(Samples([1]*6400))
            s.mark(2, 0)
            self.assertIsNone(s.endpoint)
            s.quiet(2, 0)
            s.step(Samples([2]*6400))
            self.assertEqual(len(model.sessions), 4)
            self.assertEqual(len(model.sessions[2].blocks), 2)
            self.assertEqual(len(model.sessions[3].blocks), 1)
            self.assertFalse(s.events[2]['control']['delegations'])
        self.assertTrue(all(x.closed for x in model.sessions))

    def test_rechunk_only_interruption_pcm_at_every_gate_position(self):
        import array
        class PCM(array.array):
            def copy(self):
                return PCM('i', self)
            def __setitem__(self, key, value):
                if value == 0:
                    value = array.array('i', [0]*len(self[key]))
                super().__setitem__(key,value)
        from split_web import QUERY
        data = PCM('i',range(6400*5))
        for offset in range(-320,6400,320):
            with Split(Model(),None,{},'gui',feedback=True,aligned=True) as s:
                s.step(PCM('i',data[:6400]))
                s.mark(1,offset)
                s.quiet(2,3200)
                for i in range(1,5):
                    s.step(PCM('i',data[i*6400:(i+1)*6400]))
                begin = 6400+offset
                control = s.control.blocks
                self.assertEqual([v for a,p in control for v in a],
                                 list(data[begin:begin+6400*len(control)]))
                self.assertEqual([v for a,p in s.voice.blocks for v in a],list(data))
                index=(6400+3200-offset)//6400
                self.assertEqual([i for i,(_,p) in enumerate(control) if p==QUERY],[index])
                self.assertEqual(s.endpoint,index+1+int(offset>0))

    def test_native_endpoint_is_metadata_only(self):
        x = Samples([1]*6400)
        with Split(Model(), None, {}, 'gui', feedback=True, native=True) as s:
            s.mark(0, 12)
            s.quiet(0)
            s.step(x)
            self.assertEqual(s.control.prompt,'gui')
            self.assertEqual(s.control.blocks,[([0]*12+[1]*6388,'')])
            self.assertEqual(s.voice.blocks,[(x,'')])

    def test_feedback(self):
        from split_web import QUERY
        x = Samples([1]*6400)
        with Split(Model(), None, {}, 'gui', feedback=True) as s:
            with self.assertRaises(ValueError):
                s.quiet(0)
            s.mark(0, 200)
            s.step(x)
            self.assertEqual(s.control.prompt, 'gui')
            s.quiet(1)
            s.step(x)
            s.step(x)
            self.assertEqual([v for _, v in s.control.blocks], ['', QUERY, ''])
            self.assertFalse(any(v for _, v in s.goal.blocks+s.voice.blocks))
            with self.assertRaises(ValueError):
                s.quiet(3)

    def test_reuse_requires_closed_goal_and_preserves_control_input_order(self):
        from split_web import QUERY
        model = Model()
        with Split(model, None, {}, 'gui', feedback=True, context=True) as s:
            s.mark(0, 5)
            s.step(Samples([1]*6400))
            s.quiet(1)
            s.step(Samples([2]*6400))
            self.assertIsNone(s.control)
            session = s.goal
            def respond(audio, prefix=''):
                return dict(state='response', delegations=[dict(content='original')] if s.goal else [])
            original = session.step
            def recording(audio, prefix=''):
                original(audio, prefix=prefix)
                return respond(audio, prefix)
            session.step = recording
            s.step(Samples([3]*6400))
            self.assertIs(session, s.control)
            self.assertEqual(len(model.sessions), 2)
            self.assertEqual(s.events[2]['control']['origin'], 1)
            self.assertEqual(session.blocks[-2:], [([0]*5+[1]*6395,''),([2]*6400,QUERY)])
            s.step(Samples([4]*6400))
            self.assertEqual(session.blocks[-2:], [([3]*6400,''),([4]*6400,'')])
            self.assertFalse(s.pending)

    def test_unresolved_goal_has_bounded_pending_audio(self):
        with Split(Model(), None, {}, 'gui', feedback=True, context=True) as s:
            s.mark(0, 0)
            for _ in range(10):
                s.step(Samples([1]*6400))
            with self.assertRaises(RuntimeError):
                s.step(Samples([1]*6400))

    def test_lanes(self):
        model = Model()
        audio = Samples([1] * 6400)
        with Split(model, None, {}, 'gui') as s:
            s.step(audio)
            for bad in [(-1, 0), (0, 0), (1, 6400), (True, 0), (1, -1)]:
                with self.assertRaises(ValueError):
                    s.mark(*bad)
            s.mark(1, 171)
            with self.assertRaises(ValueError):
                s.mark(2, 0)
            s.step(audio, prefix='feedback')
            self.assertEqual(s.control.prompt, CONTROL)
            self.assertEqual(s.voice.blocks[-1], (audio, 'feedback'))
            self.assertEqual(s.goal.blocks[-1], ([1]*171 + [0]*6229, ''))
            self.assertEqual(s.control.blocks, [([0]*171 + [1]*6229, '')])
            self.assertNotIn('text', s.events[1]['control'])
            s.goal.requests = [dict(content='request')]
            s.step(audio)
            self.assertIsNone(s.goal)
            self.assertEqual(s.events[2]['goal']['delegations'], ['request'])
            self.assertEqual(model.sessions[1].blocks[-1][0], [0]*6400)
            self.assertEqual(s.control.blocks[-1][0], audio)
            s.control.requests = [dict(content='label')]
            s.step(audio)
            s.step(audio)
            self.assertNotIn('control', s.events[4])
            self.assertEqual(len(model.sessions), 3)
            self.assertNotIn('goal', s.events[3])
        self.assertTrue(all(l.closed for l in model.sessions))

    async def test_boundary(self):
        async def input_events():
            yield b'pcm'
            yield '{"type":"boundary","seq":1,"offset":20}'
        with Split(Model(), None, {}, 'gui') as s:
            owner = SimpleNamespace(split=s, accepted=0)
            with self.assertRaises(ValueError):
                async for _ in BoundarySocket(owner, input_events()):
                    pass
            owner.accepted = 1
            self.assertEqual([e async for e in BoundarySocket(owner, input_events())], [b'pcm'])
            self.assertEqual(s.boundary, (1, 20))


class VetoTest(unittest.TestCase):
    def test_feedback_overlap_only_after_hint(self):
        from split_web import guard_control, QUERY
        cue = QUERY.split('。')[0][-12:]
        call = dict(state='response',delegations=['请 '+cue+'。'],protocol_errors=[])
        self.assertIs(guard_control(call,-1,QUERY),call)
        for age in range(3):
            e = guard_control(call,age,QUERY)
            self.assertEqual(e['veto'],'overlap')
            self.assertEqual(e['delegations'],[])
        self.assertTrue(call['delegations'])
        for label in ('好','取消任务','暂停当前任务，等待用户继续'):
            valid = dict(call,delegations=[label])
            self.assertIs(guard_control(valid,1,QUERY),valid)
        for invalid in (dict(call,protocol_errors=['invalid']),dict(call,delegations=['x','y'])):
            self.assertIs(guard_control(invalid,2,QUERY),invalid)

    def test_no_silent_grant(self):
        from split_web import guard_control, QUERY
        event = dict(state='listen',delegations=[],protocol_errors=[])
        for i in (0,1):
            self.assertIs(guard_control(event,i,QUERY),event)
        self.assertEqual(guard_control(event,2,QUERY),dict(event,veto='expired'))


if __name__ == '__main__':
    unittest.main()


class PlaybackTests(unittest.TestCase):
    def test_only_control_packets_count_and_echo_cannot_grant(self):
        from playback_hint import message, select
        from split_web import QUERY
        for length in (3, 4):
            with Split(Model(), None, {}, 'gui', feedback=True, aligned=True,
                       amend=True, drain=True, play=True) as s:
                s.mark(0, 320)
                block = Samples([1]*6400)
                for _ in range(length):
                    s.step(block)
                s.quiet(length, 0)
                cue = message(select(length), QUERY)
                s.control.requests = [dict(content=cue)]
                s.step(block)
                result = s.events[length]['control']
                self.assertEqual(result['profile'], 'current' if length == 3 else 'whole')
                self.assertEqual(result['blocks'], length)
                self.assertEqual(result['veto'], 'overlap')
                self.assertFalse(result['delegations'])
                self.assertTrue(all(not msg for _, msg in s.voice.blocks))
                self.assertIsNone(s.control)

    def test_refuse_undefined_and_replayed_profiles(self):
        from playback_hint import select
        for count in (True, 0, None, -1):
            with self.assertRaises(ValueError):
                select(count)
        with self.assertRaises(ValueError):
            Split(Model(), None, {}, 'gui', feedback=True, aligned=True,
                  amend=True, drain=True, play=True, reread=True)
