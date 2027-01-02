import unittest
from brief_probe import trial
from test_lane_probe import Model
from test_split_web import Samples


class Stub(Model):
    def step(self, buf, *, prefix=''):
        return super().step(buf,prefix)


class Tests(unittest.TestCase):
    def test_control_boundary(self):
        def e(c=''):
            return dict(state='response',delegations=[dict(content=c)] if c else [])
        for mode in ['query','brief','both','handoff','cue','clean','agent','prompt']:
            for events,expected in [([e(),e(),e()],'exhausted'),([e(),e('task')],'closed'),
                                    ([dict(e(),protocol_errors=['bad'])],'invalid')]:
                m=Stub(events)
                out=trial(m,None,'a\n\nb\n\nc\n\nd\n\ne',mode,[Samples([1]*6400)],0)
                self.assertEqual(out['status'],expected)
                self.assertEqual(bool(out['goal']),expected=='closed')
                self.assertEqual(out['tail'],len(events)-1)
                self.assertFalse(any(m.seen[1:]))


if __name__=='__main__':
    unittest.main()
