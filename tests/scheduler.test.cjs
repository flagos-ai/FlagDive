'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Scheduler}=require('../FlagDive/solo/scheduler.cjs');
function setup(){
  const c=new AbortController(),log=[];
  const state={ready:true,match:true,time:0};
  const q=new Scheduler({generation:3,signal:c.signal,ready:()=>state.ready,
    now:()=>state.time,note:(_,e)=>log.push(e),
    checkFront(){if(!state.match)throw Error('changed')}});
  return {c,log,q,state};
}
const observe=()=>({target:'w',front:true,elements:[{id:'one',text:'sample'}]});
test('early focus waits for speech, rechecks the foreground and runs exactly once',async()=>{
  for(const match of [true,false]){
    const {log,q,state}=setup();
    state.ready=false;
    const calls=[];
    const work=q.run('one','focus',()=>{calls.push('focus');return observe()});
    assert.equal(log[0].state,'deferred');
    await new Promise(r=>setImmediate(r));
    state.match=match;state.ready=true;
    if(match)await work;else await assert.rejects(work,/changed/);
    assert.equal(calls.length,match?1:0);
    assert.equal(log[0].revision,3);
    assert.equal(log[0].task_id,log.at(-1).task_id);
    await assert.rejects(q.run('one','focus',assert.fail),/duplicate/);
  }
});
test('one waiting read only, never repeat a write or run stale work',async()=>{
  for(const why of ['ready','changed','expired','cancelled']){
    const {q,state,c}=setup(),native=Promise.withResolvers();
    const a=q.run('a','type',()=>native.promise);
    const b=q.run('b','observe',observe);
    await assert.rejects(q.run('c','type',assert.fail),/busy/);
    await assert.rejects(q.run('d','focus',assert.fail),/busy/);
    if(why==='changed')state.match=false;
    if(why==='expired')state.time=3700;
    if(why==='cancelled')c.abort();
    native.resolve(observe());
    const out=await Promise.allSettled([a,b]);
    assert.equal(out[0].status,why==='cancelled'?'rejected':'fulfilled');
    assert.equal(out[1].status,why==='ready'?'fulfilled':'rejected');
    assert.equal(q.busy,0);
  }
});
test('a repeating observation and repeated native failure trip the stall guard',async()=>{
  const {q}=setup();
  for(const id of ['1','2','3'])await q.run(id,'observe',observe);
  assert.equal(q.stalled,true);
  await q.run('4','focus',()=>({...observe(),target:'other'}));
  assert.equal(q.stalled,false);
  for(const id of ['5','6'])await assert.rejects(q.run(id,'observe',()=>{throw Error('hidden')}));
  assert.equal(q.stalled,true);
});
