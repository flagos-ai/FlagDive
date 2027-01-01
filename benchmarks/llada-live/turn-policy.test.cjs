'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {interpret}=require('./turn-policy.cjs');
const {model}=require('./venus-channel.cjs');

const answer=(args,name='route')=>({model,choices:[{finish_reason:'tool_calls',
  message:{tool_calls:[{id:'policy',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]});
test('follow-up interpretation exposes no action tools or input text as authority',async()=>{
  for(const goal of ['先不要继续做','写下“暂停”两字','不需要暂停']){
    const res=await interpret({goal,paused:false,signal:new AbortController().signal,ask:async p=>{
      assert.equal(p.model,model);
      assert.deepEqual(p.tools.map(t=>t.function.name),['route']);
      assert.equal(JSON.parse(p.messages[1].content).delegation,goal);
      return answer({intent:'hold'});
    }});
    assert.equal(res.intent,'hold');
  }
});
test('reject malformed, direct-edit and late decisions before passing authority',async()=>{
  for(const res of [answer({intent:'go'}),answer({intent:'resume',text:'x'}),answer({intent:'pause'},'type'),
      {model,choices:[{finish_reason:'stop',message:{content:'resume'}}]}]){
    await assert.rejects(interpret({goal:'input',signal:new AbortController().signal,ask:async()=>res}));
  }
  const c=new AbortController();
  await assert.rejects(interpret({goal:'input',signal:c.signal,ask:async()=>{
    c.abort();
    return answer({intent:'resume'});
  }}),/abort/i);
});
test('only closed route results from the corresponding vocabulary are admissible',async()=>{
  const input={goal:'test',signal:new AbortController().signal,overlap:true};
  for(const intent of ['mute','ack']){
    const ask=async p=>{
      assert.deepEqual(p.tools.map(t=>t.function.name),['route']);
      return answer({intent});
    };
    assert.equal((await interpret({...input,ask})).intent,intent);
    await assert.rejects(interpret({...input,ask,overlap:false}));
  }
  await assert.rejects(interpret({...input,ask:async()=>answer({intent:'resume'})}));
});
