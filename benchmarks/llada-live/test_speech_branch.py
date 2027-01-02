"""No GPU required. Verify state isolation and the endpoint-only retry path."""
from collections import deque
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from speech_branch import fork_live
from speech_retry import branch_endpoint, LIMIT
from split_web import project
from test_split_web import Samples
from test_speech_retry import step


class Tensor:
    def __init__(self, values):
        self.values = list(values)

    def __getitem__(self, key):
        return Tensor(self.values[key[1]])

    def copy_(self, other):
        self.values[:] = other.values


class KV(Tensor):
    def __getitem__(self, key):
        part = super().__getitem__(key)
        part.copy_ = lambda other: self.values.__setitem__(key[1],other.values)
        return part


class LLaDA3LiveCudaCache:
    def __init__(self, capacity):
        self.capacity=capacity
        self.length=0
        self.kv=KV([0]*capacity)
        self.state,self.conv,self.slots=Tensor([0]),Tensor([0]),Tensor([0])

    def advance(self,n):
        self.length+=n


class Tests(unittest.TestCase):
    def test_branch_excludes_scratch_and_breaks_mutable_aliases(self):
        c=LLaDA3LiveCudaCache(4)
        c.advance(2)
        c.kv.values[:]=[3,5,7,9]
        c.state.values[0],c.conv.values[0]=2,4
        lane=SimpleNamespace(mode='ar',sampling='greedy',cache=c,generation_options={},
            model=SimpleNamespace(new_cache=LLaDA3LiveCudaCache),
            protocol=SimpleNamespace(tags=SimpleNamespace(pending=[42])),
            audio=SimpleNamespace(seen=2,history=deque([1,2],maxlen=8)))
        child=fork_live(lane)
        self.assertIs(child.model,lane.model)
        child.protocol.tags.pending.clear()
        child.audio.history.clear()
        c.state.values.clear()
        c.conv.values.clear()
        c.kv.values[0]=100
        self.assertEqual(child.cache.length,2)
        self.assertEqual(child.cache.kv.values,[3,5,0,0])
        self.assertEqual(child.cache.conv.values,[4])
        self.assertEqual(child.cache.state.values,[2])
        self.assertEqual(lane.protocol.tags.pending,[42])
        self.assertEqual(list(lane.audio.history),[1,2])
        lane.sampling='rejection'
        with self.assertRaises(ValueError):
            fork_live(lane)

    @patch('speech_branch.checkpoint')
    def test_retries_only_last_chunk_and_discards_on_success(self, checkpoint):
        from unittest.mock import MagicMock
        lane=MagicMock()
        lane.audio.seen=8
        child=MagicMock()
        checkpoint.return_value=child,1
        child.step.side_effect=[step(),step('valid')]
        lane.step.return_value=step(errors=['unclosed_delegation_at_turn_end'])
        buf=Samples([5]*6400)
        result=branch_endpoint(lane,buf,'query',project,lambda a,b,e,p:e)
        self.assertEqual(result['delegations'],['valid'])
        self.assertEqual(result['reread']['blocks'],9)
        self.assertEqual([c.args[0][0] for c in child.step.call_args_list],[5,0])
        self.assertTrue(all(not c.kwargs for c in child.step.call_args_list))
        self.assertEqual(child.__exit__.call_count,1)
        for result in [step('pause'),step(errors=['nested_delegation'])]:
            lane.step.return_value=result
            got=branch_endpoint(lane,buf,'query',project,lambda a,b,e,p:e)
            self.assertNotIn('reread',got)
        self.assertEqual(child.step.call_count,2)
        self.assertEqual(child.__exit__.call_count,3)
        checkpoint.reset_mock()
        lane.audio.seen=LIMIT
        self.assertNotIn('branch',branch_endpoint(lane,buf,'query',project,lambda a,b,e,p:e))
        checkpoint.assert_not_called()
