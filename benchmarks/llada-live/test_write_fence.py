import json
import unittest
from write_fence import command


class WorkerTest(unittest.TestCase):
    def check(self, reply, at=10):
        calls, sent, edges = [], [], {}
        ticks = iter([0, at, at+1])
        ok = command(dict(seq=8, guard=True), edges, 'save', lambda: calls.append(True),
                     lambda **args: sent.append(args), lambda: json.dumps(reply), lambda: next(ticks))
        self.assertEqual(sent, [dict(seq=8, stage='save')])
        self.assertEqual(calls, [True] if ok else [])
        self.assertIn('save_submit' if ok else 'save_denied', edges)
        return ok

    def test_grant(self):
        grant = dict(seq=8, stage='save', granted=True)
        self.assertTrue(self.check(grant))
        self.assertFalse(self.check(grant, 76))
        for change in [dict(seq=7), dict(granted=False), dict(stage='paste'), dict(granted=1)]:
            self.assertFalse(self.check({**grant, **change}))


if __name__ == '__main__':
    unittest.main()
