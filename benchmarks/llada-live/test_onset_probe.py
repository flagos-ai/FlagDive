import unittest
from onset_probe import read, MODES, QUERY, CLEAN, RELAY


class Lane:
    def __init__(self, close_at):
        self.close_at = close_at
        self.steps = []

    def step(self, buf, prefix=''):
        self.steps.append((buf,prefix))
        calls = [{'content': 'closed'}] if len(self.steps)==self.close_at else []
        return dict(state='response',delegations=calls)


class OnsetTest(unittest.TestCase):
    def test_exact_audio_and_hints(self):
        expected = {'baseline':['','',QUERY], 'warm':['','','',QUERY], 'relay':[RELAY,'','',''],
                    'before':[CLEAN,'','',''], 'onset':[CLEAN,'',''], 'split':[RELAY,'','',CLEAN]}
        for mode in MODES:
            lane = Lane(len(expected[mode]))
            self.assertEqual(read(lane,[1,2,3],mode)['status'],'closed')
            self.assertEqual(lane.steps,list(zip(range(4-len(expected[mode]),4),expected[mode])))

    def test_early_never_accepted(self):
        for mode in MODES:
            self.assertEqual(read(Lane(1),[1,2,3],mode)['status'],'early')
        with self.assertRaises(ValueError):
            read(Lane(1),[1],'baseline')

    def test_waiting_at_boundary_is_not_missing_after_followup(self):
        class Listen(Lane):
            def step(self, buf, prefix=''):
                event = super().step(buf,prefix)
                if not event['delegations']:
                    event['state']='listen'
                return event
        samples = [1,2,3]
        self.assertEqual(read(Listen(4),samples,'baseline')['status'],'missing')
        for n in (4,5,6):
            lane = Listen(n)
            r = read(lane,samples,'tail')
            self.assertEqual(r['tail'],min(n-3,2))
            self.assertEqual(r['status'],'closed' if n<=5 else 'missing')
            self.assertEqual(lane.steps[:3],[(1,''),(2,''),(3,QUERY)])
            self.assertTrue(all(t==(0,'') for t in lane.steps[3:]))

    def test_playback_hints_do_not_encode_an_answer(self):
        from onset_probe import PLAYBACK, feedback
        for mode in PLAYBACK:
            lane=Lane(4)
            result=read(lane,[1,2,3],mode)
            self.assertEqual(result['status'],'closed')
            self.assertEqual(lane.steps,[(1,''),(2,''),(3,feedback(mode,2,2)),(0,'')])
            self.assertTrue(lane.steps[2][1])
