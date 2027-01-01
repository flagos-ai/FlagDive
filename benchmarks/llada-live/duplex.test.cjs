'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Duplex,nextBinding}=require('./duplex.cjs');
const plugin={id:'test',tools:()=>[{name:'edit',description:'Set a named test field.',
  parameters:{type:'object',additionalProperties:false,required:['field','value'],
    properties:{field:{type:'string'},value:{type:'string'}}}}]};
const edit=(field,value)=>({kind:'edit',args:{field,value}});

async function rig(overrides={}){
  const rows=new Map(),writes=[],events=[],speech=[];
  const driver={
    windowId:11,app:'fixture',check:async()=>({window_id:11}),
    mark:()=>({id:1,app:'fixture',captured:performance.now()}),
    issue({args},{check,revision}){
      check();rows.set(args.field,args.value);writes.push([revision,args.field,args.value]);
      return {posted:true};
    },
    verify:({args})=>rows.get(args.field)===args.value,
    readback:({args})=>rows.get(args.field)===args.value?'confirmed':'absent',
    finalCheck:effects=>effects.length===writes.length,
    ...overrides.driver
  };
  const task=await Duplex.create({model:'offline',driver,plugin,
    plan:overrides.plan??[edit('a','1'),edit('b','2')],note:(type,data)=>events.push({type,...data}),
    playback:{clear:()=>speech.push('stop'),confirm:()=>speech.push('confirmed')}});
  const step=()=>task.step(nextBinding(task.view()));
  const control=(kind,opts)=>task.resolve(task.begin(),{kind,...opts});
  return {task,rows,writes,driver,events,step,control,speech};
}

test('backchannel and audio interruption have separate effects on the current revision',async()=>{
  const {task,step,speech,control,events}=await rig();
  const ticket=task.begin();
  await assert.rejects(step(),/admission/);
  await task.resolve(ticket,{kind:'ack'});
  assert.deepEqual(speech,[]);
  await step();
  await control('silence');
  await step();
  assert.equal((await task.confirm()).verified,true);
  assert.equal(task.view().revision,0);
  assert.deepEqual(speech,['stop']);
  assert.equal(events.filter(x=>x.type==='pi.dispatch').length,2);
  await assert.rejects(task.confirm(),/unavailable/);
});

test('a late planner is superseded even if both requests have identical goals',async()=>{
  const {task,step,writes}=await rig();
  const ready=Promise.withResolvers(),late=Promise.withResolvers();
  const old=task.delegate({seq:4,goals:['change','keep']},async(goals,ticket)=>{
    assert.deepEqual(goals,['change','keep']);ready.resolve(ticket);return late.promise;
  });
  const ticket=await ready.promise;
  await assert.rejects(step(),/admission/);
  await task.delegate({seq:5,goals:['change','keep']},async()=>({kind:'revise',from:0,remove:1,steps:[edit('a','3')]}));
  assert.equal(ticket.signal.aborted,true);
  late.resolve({kind:'revise',from:0,remove:1,steps:[edit('a','stale')]});
  await assert.rejects(old,/Expired/);
  assert.equal(await task.delegate({seq:5,goals:['Cancel']},assert.fail),null);
  await step();await step();
  assert.deepEqual(writes,[[1,'a','3'],[1,'b','2']]);
});

test('a closed stop delegation ends work while a stale inference ignores cancellation',async()=>{
  const {task,step,writes}=await rig();
  const late=Promise.withResolvers();
  const old=task.delegate({seq:0,goals:['update']},()=>late.promise);
  const cancelled=await task.delegate({seq:1,goals:['停止操作。','update']},assert.fail);
  assert.equal(cancelled.status,'cancelled');
  late.resolve({kind:'resume'});
  await assert.rejects(old,/Expired/);
  await assert.rejects(step());
  assert.throws(()=>task.begin(),/closed/);
  assert.deepEqual(writes,[]);
});

test('an intervention during asynchronous device preflight cannot commit stale work',async()=>{
  const {task,driver,step,writes,control}=await rig();
  const original=driver.issue;
  const admitted=Promise.withResolvers(),release=Promise.withResolvers();
  driver.issue=async(...args)=>{admitted.resolve();await release.promise;return original(...args)};
  const old=step();
  await admitted.promise;
  const change=control('revise',{from:0,remove:1,steps:[edit('a','new')]});
  release.resolve();
  await assert.rejects(old);
  await change;
  await step();
  assert.deepEqual(writes,[[1,'a','new']]);
});

test('a write may have landed before pause, reconcile without repeating it',async()=>{
  const {driver,step,writes,control}=await rig();
  const original=driver.issue;
  const done=Promise.withResolvers(),release=Promise.withResolvers();
  driver.issue=async(...args)=>{const r=original(...args);done.resolve();await release.promise;return r};
  const old=step();await done.promise;
  await control('pause');release.resolve();
  await assert.rejects(old);
  const resumed=await control('resume');
  assert.equal(resumed.next,1);
  await step();
  assert.deepEqual(writes,[[0,'a','1'],[1,'b','2']]);
});

test('unknown effects and manual edits stop automatic recovery',async()=>{
  const {task,rows,step,control}=await rig();
  await step();await control('pause');
  rows.set('a','user');
  await assert.rejects(control('resume'),/changed/);
  await assert.rejects(step());
  task.cancel();
});

test('success speech needs independent final verification and a current binding',async()=>{
  const gate=Promise.withResolvers();
  const {task,driver,step,speech}=await rig();
  await step();await step();
  driver.finalCheck=()=>false;
  await assert.rejects(task.confirm(),/readback/);
  driver.finalCheck=()=>gate.promise;
  const work=task.confirm();
  task.cancel();
  gate.resolve(true);
  await assert.rejects(work,/Late/);
  assert.ok(!speech.includes('confirmed'));
});

test('wrong task, stale steps, disconnected windows and malformed Pi parameters never write',async()=>{
  const {task,step,driver,writes}=await rig();
  const binding=nextBinding(task.view());
  await assert.rejects(task.step({...binding,task_id:'other'}));
  await assert.rejects(task.step({...binding,revision:1}));
  await assert.rejects(task.step({...binding,step_id:'other'}));
  driver.check=async()=>({window_id:12});
  await assert.rejects(step(),/Window/);
  assert.equal(writes.length,0);
  const bad=await rig({plan:[edit('a',4)]});
  await assert.rejects(bad.step());
  assert.equal(bad.writes.length,0);
});

test('two changes preserve the tail, stale receipts cannot authorize the next step',async()=>{
  const {task,step,writes,control,speech}=await rig({plan:[edit('a','1'),edit('b','2'),edit('c','3')]});
  const old=nextBinding(task.view());
  await step();
  await control('revise',{steps:[edit('p','p1')]});
  await step();await step();
  await control('revise',{steps:[edit('q','q1')]});
  await assert.rejects(task.step(old));
  await step();await step();await task.confirm();
  assert.deepEqual(writes,[[0,'a','1'],[1,'p','p1'],[1,'b','2'],[2,'q','q1'],[2,'c','3']]);
  assert.deepEqual(speech,['stop','stop','confirmed']);
});
