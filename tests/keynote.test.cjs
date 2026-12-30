'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {tools,command}=require('../FlagDive/plugins/keynote/slides.cjs');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');
const {execute:applyPages}=require('../FlagDive/plugins/keynote/index.cjs');
const {wavPCM}=require('../FlagDive/solo/presentation.cjs');
const schema=tools('X');
const name=schema[0].name;

test('presentation actions are isolated from the desktop policy',()=>{
  assert.throws(()=>new Realtime({tools:schema}),/policy/);
  assert.throws(()=>new Realtime({scope:'presentation',tools:[{name:'switch_app'}]}),/policy/);
  assert.equal(new Realtime({scope:'presentation',tools:schema}).state,'idle');
});
test('only a complete model argument can supply slides',()=>{
  for(const slides of ['','X','封面|X|','封面|A|B;C','<script>|A|B','收尾|A|B|C','聚焦|X|\u0000'])
    assert.throws(()=>command(name,{slides}));
  assert.throws(()=>command(name,{slides:'封面|A|B',filename:'X'}));
  assert.deepEqual(command(name,{slides:'封面｜A｜B；流程|C|D'}).pages,
    [{layout:'封面',title:'A',body:'B'},{layout:'流程',title:'C',body:'D'}]);
  assert.throws(()=>wavPCM(Buffer.from('bad')));
});
function mock(){
  const calls=[];
  const driver={app:'Keynote',
    mark:()=>({id:8,app:'Keynote',captured:performance.now()}),check:async()=>calls.push('check'),
    insert:async i=>{calls.push('insert');return {ok:true,count:i+1}},
    save:async()=>calls.push('save'),export:async()=>calls.push('export'),
    verify:async()=>{calls.push('verify');return {ok:true,pages:2}}
  };
  return {calls,driver,note:()=>{},visible:async()=>calls.push('frame'),guard:()=>{},
    pages:command(name,{slides:'并列|A|B;聚焦|C|D'}).pages};
}
test('wait for every native edit and frame before saving and exporting',async()=>{
  const session=mock();
  assert.equal((await applyPages(session)).ok,true);
  assert.deepEqual(session.calls,['check','insert','frame','check','insert','frame','check','save','check','export','verify']);
});
test('no save or export on lost window, changed text or cancellation',async()=>{
  for(const failure of ['check','insert','guard','visible']){
    const m=mock();
    const fail=()=>{throw Error('stopped')};
    if(failure==='insert')m.driver.insert=()=>({ok:false,count:1});
    else if(failure==='check')m.driver.check=fail;
    else m[failure]=fail;
    await assert.rejects(applyPages(m));
    assert(!m.calls.includes('export')&&!m.calls.includes('save'));
  }
});

const {Receipts}=require('../FlagDive/solo/receipts.cjs');
test('a reconciled page is never inserted twice',async()=>{
  const m=mock();
  m.driver.insert=async()=>{m.calls.push('insert');throw Error('lost reply')};
  m.driver.matches=async prefix=>{m.calls.push('observe'+prefix.length);return true};
  m.queue=new Receipts(m);
  await applyPages(m);
  assert.equal(m.calls.filter(v=>v==='insert').length,2);
  assert.equal(m.queue.reconciled,2);
  assert.equal(m.queue.confirmed,2);
});
test('reject obsolete and concurrent writes, including a cancelled generation',async()=>{
  const m=mock();
  m.driver.windowId=4;
  m.driver.check=async()=>({window_id:4});
  const steps=[];
  m.note=(_,d)=>steps.push(d.state);
  const queue=new Receipts(m);
  const pending=queue.dispatch('insert',0,async()=>{queue.invalidate('takeover')});
  await assert.rejects(queue.dispatch('save',0,async()=>{}),/in flight/);
  await assert.rejects(pending,/takeover/);
  await assert.rejects(queue.dispatch('insert',1,async()=>{}),/takeover/);
  assert(!steps.includes('verified'));
  const target=new Receipts(m);
  m.driver.check=async()=>({window_id:5});
  await assert.rejects(target.dispatch('save',0,async()=>{}),/Window changed/);
});
test('reject stale frames, model control tokens and expired plans',async()=>{
  assert.throws(()=>command(name,{slides:'1|A|B end of listen'}));
  let t=0;
  const m=mock();
  m.clock=()=>t+=450;
  m.driver.mark=()=>({id:8,app:'Keynote',captured:-1});
  const q=new Receipts(m);
  await assert.rejects(q.dispatch('insert',0,async()=>{}),/Missing fresh/);
  t=50000;
  await assert.rejects(q.dispatch('insert',0,async()=>{}),/deadline/);
});
