'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {overlap}=require('./overlap-query.cjs');
const {plan,model}=require('./venus-channel.cjs');
test('retry an unsubmitted scope miss once and never replay its tool ID',async()=>{
  for(const mode of ['ok','stale','wrong']){
    let frame=0;
    const sent=[],log=[];
    const attempt=plan({goal:'edit',tools:[{name:'type'},{name:'finish'}],serial:true,
      current:()=>true,signal:new AbortController().signal,emit:(e,d)=>log.push([e,d]),
      frame:async()=>({png:'view',frame:++frame}),
      ask:async()=>({model,choices:[{finish_reason:'tool_calls',message:{tool_calls:[{
        id:mode==='stale'?'old':String(frame),type:'function',function:{
          name:frame===3?'finish':'type',arguments:JSON.stringify(frame===3?{}:{text:frame===1||mode==='wrong'?'a':'ab'})}
      }]}}]}),
      acceptFirst:call=>call.args.text==='ab',
      dispatch:async call=>{sent.push(call.id);return {ok:true}}});
    if(mode==='ok'){await attempt;assert.deepEqual(sent,['2','3'])}
    else{await assert.rejects(attempt);assert.deepEqual(sent,[])}
    assert.deepEqual(log.filter(([e])=>e==='retry').map(([,e])=>e.status),['scope']);
  }
});
test('parallel proposal requires exact image, history and request and is single use',async()=>{
  const route=new AbortController(),task=new AbortController();
  const prompt={task:'one',image:'frame1',history:[]};
  for(const change of [{},{task:'two'},{image:'frame2'},{history:[1]}]){
    let calls=0;
    const events=[];
    const ask=overlap(prompt,route.signal,e=>events.push(e),async()=>++calls);
    assert.equal(calls,1);
    const same=!Object.keys(change).length;
    assert.equal(await ask({...prompt,...change},task.signal),same?1:2);
    assert.equal(await ask(prompt,task.signal),same?2:3);
    assert.deepEqual(events,[same?'proposal.join':'proposal.changed']);
  }
});
test('either generation can interrupt a pending proposal',async()=>{
  for(const which of [0,1]){
    const controllers=[new AbortController(),new AbortController()];
    const job=Promise.withResolvers();
    const ask=overlap({},controllers[0].signal,()=>assert.fail(),()=>job.promise);
    const pending=ask({},controllers[1].signal);
    controllers[which].abort();
    job.resolve({reply:1});
    await assert.rejects(pending,/abort/i);
  }
});
test('HTTP failure is delivered once, a real retry queries the model again',async()=>{
  let calls=0;
  const c=new AbortController();
  const ask=overlap({},c.signal,()=>{},async()=>{
    if(++calls===1)throw Object.assign(Error('failure'),{status:500});
    return 'fresh';
  });
  await assert.rejects(ask({},c.signal),{status:500});
  assert.equal(await ask({},c.signal),'fresh');
});
test('proposal miss reports whether the current view changed without logging the screen',async()=>{
  const c=new AbortController();
  const body=(url,label)=>({messages:[{content:[{text:label},{image_url:{url}}]}]});
  for(const pixels of [false,true]){
    const events=[];
    const ask=overlap(body('before','job'),c.signal,(k,data)=>events.push([k,data]),async()=>1);
    await ask(body(pixels?'after':'before','other'),c.signal);
    assert.deepEqual(events,[['proposal.changed',{pixels}]]);
  }
});
