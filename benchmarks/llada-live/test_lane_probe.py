import unittest
from lane_probe import trial

class Model:
    def __init__(self, events):
        self.seen=[]
        self.events=iter(events)

    def new_duplex_session(self, tok, **options):
        self.options=options
        return self

    def __enter__(self):
        return self

    def __exit__(self,*args):
        pass

    def step(self, buf, prefix):
        self.seen.append(prefix)
        return next(self.events)

class Tests(unittest.TestCase):
    def test_handoff_must_be_unique_closed_and_after_endpoint(self):
        empty=dict(state='listen',delegations=[],text='ignore')
        call=dict(state='response',delegations=[{'content':'test'}])
        for first,last,expected in [
            (call,empty,'early'),(empty,empty,'missing'),(empty,call,'closed'),
            (empty,dict(call,delegations=call['delegations']*2),'invalid'),
            (empty,dict(call,protocol_errors=['tag']),'invalid'),
            (empty,dict(call,state='listen'),'unbound')]:
            model=Model([first,last])
            result=trial(model,None,'p','feedback',[1,2],1)
            self.assertEqual(result['status'],expected)
            self.assertEqual(result['goal'],'test' if expected=='closed' else '')
            self.assertEqual(model.seen,[''] if expected=='early' else ['','feedback'])
            self.assertEqual(model.options['sampling'],'greedy')

if __name__=='__main__':
    unittest.main()
