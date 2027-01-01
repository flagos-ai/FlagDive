import unittest
from speech_retry import ControlBuffer, LIMIT
from split_web import project
from test_lane_probe import Model
from test_split_web import Samples


def step(*texts, state='response', errors=None):
    return dict(state=state, delegations=[dict(content=t) for t in texts], protocol_errors=errors or [])


class Retry(unittest.TestCase):
    def test_one_closed_replacement(self):
        for errors in (['unclosed_delegation_at_turn_end'], ['Unsettled endpoint']):
            first=project(step(errors=errors))
            for events,ok in [
                ([step(),step('continue')],True),
                ([step(),step(),step(),step('continue')],True),
                ([step(),step(),step(),step(),step('late')],False),
                ([step('premature')],False),([step(),step(' ')],False),
                ([step(),step('bad','more')],False),([step(),step('s',state='listen')],False),
                ([step(),step('s',errors=['nested_delegation'])],False)
            ]:
                b=ControlBuffer()
                b.append(Samples([1]))
                b.append(Samples([2]))
                m=Model(events)
                class Session(Model):
                    def step(self,buf):
                        m.seen.append(buf[0])
                        return next(m.events)
                out=b.finish(first,lambda:Session([]),project)
                self.assertEqual(out['delegations'],['continue'] if ok else [])
                self.assertEqual(out['protocol_errors'],[] if ok else errors)
                self.assertEqual(m.seen,[1,2,0,0][:len(m.seen)])
                self.assertIs(b.finish(first,None,project),first)

    def test_no_truncation_and_no_overrides(self):
        for first in [step(),step('pause'),step('x',errors=['Unsettled endpoint']),
                      step(errors=['nested_delegation']),step(errors=['invalid_first_state'])]:
            buf=ControlBuffer()
            buf.append(Samples([1]))
            first=project(first)
            self.assertIs(buf.finish(first,None,project),first)
        buf=ControlBuffer()
        for i in range(LIMIT+3):
            buf.append(Samples([i]))
        first=project(step(errors=['Unsettled endpoint']))
        self.assertIs(buf.finish(first,None,project),first)

    def test_integrated_lane_has_no_status_or_prior_audio(self):
        from split_web import Split, QUERY
        from test_split_web import Model
        from unittest.mock import Mock

        model = Model()
        with Split(model, None, {}, 'gui', feedback=True, aligned=True, amend=True,
                   drain=True, reread=True) as s:
            s.step(Samples([7]*6400))
            s.mark(1, 0)
            s.step(Samples([2]*6400))
            original = s.control
            s.quiet(2, 0)
            original.step=Mock(return_value=step(errors=['unclosed_delegation_at_turn_end']))
            fresh=model.new_duplex_session(None,system_prompt='gui')
            fresh.step=Mock(side_effect=[step(),step('new')])
            s.fresh=lambda:fresh
            s.step(Samples([3]*6400))
            observed=s.events[2]['control']
            self.assertEqual(observed['delegations'], ['new'])
            self.assertEqual(observed['reread']['blocks'], 2)
            self.assertEqual(observed['reread']['cause'], 'unclosed')
            self.assertEqual(original.step.call_args.kwargs['prefix'],QUERY)
            self.assertEqual([r.args[0][0] for r in fresh.step.call_args_list], [2,3])
            self.assertTrue(all(not r.kwargs for r in fresh.step.call_args_list))
            self.assertTrue(fresh.closed)
            self.assertIsNone(s.buffer)
            self.assertEqual([a[0] for a,p in s.voice.blocks],[7,2,3])
