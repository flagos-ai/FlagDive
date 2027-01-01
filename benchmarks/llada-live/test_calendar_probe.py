"""No CUDA and no global calendar changes. Check the resolver's lifetime."""
import unittest
import sys
from types import ModuleType
from unittest.mock import patch
from contextlib import nullcontext
from types import SimpleNamespace
from calendar_probe import session


class CalendarTest(unittest.TestCase):
    def test_context_is_restored_before_first_token_and_on_error(self):
        def resolve(value, default, now=None):
            return {'text': value + (now.isoformat() if now else 'normal')}
        live = SimpleNamespace(session_prompt=resolve)
        root = ModuleType('llada_live_thinker')
        root.duplex_llada_live = live
        root.system_prompt = SimpleNamespace(session_prompt=resolve)
        def start(tok,system_prompt,**kwargs):
            stamp = live.session_prompt(system_prompt,'')
            if tok is None:
                raise RuntimeError('deliberate')
            return nullcontext(SimpleNamespace(prompt=stamp))
        model = SimpleNamespace(new_duplex_session=start)
        with patch.dict(sys.modules,{'llada_live_thinker':root,
                                     'llada_live_thinker.system_prompt':root.system_prompt}):
            stamps = []
            for mode in ['tail-1','tail-2','repeat-1']:
                with session(model,1,'prompt',mode) as (lane,digest):
                    self.assertIs(live.session_prompt,resolve)
                    self.assertIn('2027-01-0'+mode[-1],lane.prompt['text'])
                    stamps.append(digest)
            self.assertEqual(stamps[0],stamps[2])
            self.assertNotEqual(stamps[0],stamps[1])
            with self.assertRaisesRegex(RuntimeError,'deliberate'):
                with session(model,None,'prompt','tail-1'):
                    self.fail()
            self.assertIs(live.session_prompt,resolve)
