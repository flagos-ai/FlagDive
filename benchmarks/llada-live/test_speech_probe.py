import unittest
from speech_probe import measure
from test_lane_probe import Model


class Tests(unittest.TestCase):
    def test_do_not_repair_or_reuse_broken_requests(self):
        for expected, errors, count in [
            ('invalid', ['unclosed_delegation_at_turn_end'], 0),
            ('invalid', [], 2), ('closed', [], 1), ('missing', [], 0)
        ]:
            empty=dict(state='listen',delegations=[],delegation_started=False,turn_eos=False)
            decision=dict(empty,state='response',delegation_started=True,
                          protocol_errors=errors,delegations=[dict(content='x')]*count)
            model=Model([empty,empty,decision,empty])
            out=measure(model,None,('delayed','prompt','hint',1),range(4),1)
            self.assertEqual(out['status'], expected)
            self.assertEqual(out['goal'], 'x' if expected=='closed' else '')
            self.assertEqual(model.seen[:3],['','','hint'])
            self.assertEqual(len(model.seen),4 if expected=='missing' else 3)
