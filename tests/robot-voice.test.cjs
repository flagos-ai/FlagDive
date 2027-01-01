'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {TaskState}=require('../FlagDive/solo/task-state.cjs');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');
const loud=Buffer.alloc(640,32),quiet=Buffer.alloc(640);
const plugin=()=>import('../FlagDive/plugins/robot/interrupt.mjs');

function orders(){
  return [20,7,41].flatMap((order,item)=>[
    {kind:'pick',order,item},{kind:'deposit',order,item,bin:'A'}
  ]);
}

function fixture(plan=[{kind:'deposit',item:0,bin:'A'},{kind:'deposit',item:1,bin:'A'}]){
  const task=new TaskState({plan});
  const run=(execute,verify=()=>true)=>task.run({index:task.snapshot().next,generation:task.generation,
    queue:{generation:task.generation,invalidate(){},dispatch:(_,i,fn)=>fn(null,()=>{},()=>{})},
    execute,verify});
  return {task,run};
}

test('energy needs two consecutive packets and cannot authorize a new destination',async()=>{
  const {armInterrupt,applyInstruction}=await plugin();
  const {task}=fixture();
  const feed=armInterrupt(task,0,0);
  assert.equal(feed(loud,0),undefined);
  feed(quiet,20);
  feed(loud,40);
  assert.equal(task.snapshot().status,'active');
  const ticket=feed(loud,60);
  assert.equal(ticket.onset,40);
  assert.equal(task.snapshot().status,'paused');
  assert.throws(()=>feed(loud,80),/Invalid voice/);
  for(const intent of ['pause','unclear'])assert.equal(await applyInstruction(task,ticket,intent),'paused');
  await assert.rejects(applyInstruction(task,ticket,'D'),/Invalid voice/);
  assert.equal(task.snapshot().status,'paused');
  assert.equal(await applyInstruction(task,ticket,'resume',()=>true),'resumed');
  await assert.rejects(applyInstruction(task,ticket,'C'),/Superseded/);
});

test('a correction changes exactly the interrupted deposit and preserves the next one',async()=>{
  const {armInterrupt,applyInstruction}=await plugin();
  const {task,run}=fixture();
  const next=task.snapshot().steps[1].step_id;
  const feed=armInterrupt(task,0,0);
  let ticket;
  await assert.rejects(run(()=>{feed(loud,0);ticket=feed(loud,20)}),/Superseded/);
  await assert.rejects(applyInstruction(task,ticket,'B',()=> 'unknown'),/still unknown/);
  assert.equal(task.snapshot().status,'paused');
  assert.equal(await applyInstruction(task,ticket,'B',()=> 'absent'),'redirected');
  assert.equal(task.snapshot().steps[1].step_id,next);
  const seen=[];
  await run(step=>seen.push(step));
  await run(step=>seen.push(step));
  assert.deepEqual(seen,[{kind:'deposit',item:0,bin:'B'},{kind:'deposit',item:1,bin:'A'}]);
});

test('a second correction retires both older places without consuming the next item',async()=>{
  const {armInterrupt,applyInstruction}=await plugin();
  for(const [first,last] of [['C','B'],['B','C']]){
    const {task,run}=fixture();
    const next=task.snapshot().steps[1].step_id;
    const seen=[];
    async function interrupt(){
      const feed=armInterrupt(task,0,0);
      let ticket;
      await assert.rejects(run(step=>{
        seen.push(step.bin);
        feed(loud,0);ticket=feed(loud,20);
      }),/Superseded/);
      return ticket;
    }
    const initial=await interrupt();
    assert.equal(await applyInstruction(task,initial,first,()=> 'absent'),'redirected');
    const second=await interrupt();
    assert.notEqual(second.stepId,initial.stepId);
    assert.ok(second.generation>initial.generation);
    await assert.rejects(applyInstruction(task,initial,first,()=> 'absent'),/Superseded/);
    assert.equal(await applyInstruction(task,second,'unclear',()=> 'absent'),'paused');
    await assert.rejects(run(()=>assert.fail('unexpected release')),/unavailable/);
    await assert.rejects(applyInstruction(task,second,last,()=> 'unknown'),/still unknown/);
    assert.equal(task.snapshot().status,'paused');
    assert.equal(await applyInstruction(task,second,last,()=> 'absent'),'redirected');
    await run(step=>seen.push(step.bin));
    assert.equal(task.snapshot().steps[1].step_id,next);
    await run(step=>seen.push(step.bin));
    assert.deepEqual(seen,['A',first,last,'A']);
    assert.equal(task.snapshot().status,'complete');
  }
});

test('if release is confirmed on second readback the first correction stands',async()=>{
  const {armInterrupt,applyInstruction}=await plugin();
  const {task,run}=fixture();
  let ticket;
  for(const [bin,decision,result] of [['A','C','redirected'],['C','B','too_late']]){
    const feed=armInterrupt(task,0,0);
    await assert.rejects(run(step=>{
      assert.equal(step.bin,bin);
      feed(loud,0);ticket=feed(loud,20);
    }),/Superseded/);
    assert.equal(await applyInstruction(task,ticket,decision,step=>{
      assert.equal(step.bin,bin);
      return bin==='C'?'confirmed':'absent';
    }),result);
  }
  assert.equal(task.snapshot().confirmed,1);
  await run(step=>assert.deepEqual(step,{kind:'deposit',item:1,bin:'A'}));
});

test('after release a settled placement is retained whether confirmation was pending or complete',async()=>{
  const {armInterrupt,applyInstruction}=await plugin();
  for(const confirmed of [true,false]){
    const {task,run}=fixture();
    const first=task.snapshot().steps[0].step_id;
    const feed=armInterrupt(task,0,0);
    let ticket;
    const interrupt=()=>{feed(loud,0);ticket=feed(loud,20)};
    if(confirmed){await run(()=>{});interrupt()}
    else await assert.rejects(run(interrupt),/Superseded/);
    assert.equal(await applyInstruction(task,ticket,'C',()=> 'confirmed'),'too_late');
    assert.equal(task.snapshot().next,1);
    assert.equal(task.snapshot().steps[0].step_id,first);
    await run(step=>assert.equal(step.bin,'A'));
  }
});

test('a delayed decision cannot change a newer pause or another task',async()=>{
  const {armInterrupt,applyInstruction}=await plugin();
  const {task}=fixture();
  const feed=armInterrupt(task,0,0);
  feed(loud,0);
  const ticket=feed(loud,20);
  const other=fixture().task;
  other.pause();
  task.pause();
  for(const target of [task,other]){
    await assert.rejects(applyInstruction(target,ticket,'C',()=> 'absent'),/Superseded/);
    assert.equal(target.snapshot().status,'paused');
  }
});

test('voice scope has no point, motion, release or desktop capability',()=>{
  const options={scope:'robot-voice',omni:true,quiet:true,taskPrompt:'listen',transport(){}};
  for(const name of ['robot_point','robot_move','robot_grip','click','pick','place']){
    assert.throws(()=>new Realtime({...options,tools:[{name}]}),/invalid policy/);
    assert.throws(()=>new Realtime({...options,scope:'robot-order-voice',tools:[{name}]}),/invalid policy/);
  }
  const scoped=new Realtime({...options,scope:'robot-order-voice',tools:[{name:'robot_instruction'}]});
  assert.throws(()=>scoped.screenshot('/9j/AA==',loud),/invalid voice media/);
  const s=new Realtime({...options,tools:[{name:'robot_instruction'}]});
  assert.throws(()=>s.screenshot('/9j/AA==',loud),/invalid voice media/);
  const camera=new Realtime({...options,scope:'robot',tools:[{name:'robot_point'}]});
  assert.throws(()=>camera.screenshot('/9j/AA==',Buffer.alloc(32000)),/invalid voice media/);
});

test('next cannot skip a missing pick or cross a mismatched parcel boundary',async()=>{
  const {armInterrupt,applyInstruction}=await plugin();
  const pick={kind:'pick',item:1},place={kind:'deposit',item:1,bin:'A'};
  for(const suffix of [[],[place],[pick],[pick,{...place,item:2}],
    [{...pick,item:0},{...place,item:0}],[{kind:'wait'},pick,place]]){
    const task=new TaskState({plan:[{kind:'deposit',item:0,bin:'A'},...suffix]});
    assert.throws(()=>armInterrupt(task,0,1,{scoped:true}),/Wrong active/);
    const feed=armInterrupt(task,0,0,{scoped:true});
    feed(loud,0);
    const ticket=feed(loud,20);
    const paused=task.snapshot();
    await assert.rejects(applyInstruction(task,ticket,'next:B',()=>assert.fail()),/No pending/);
    assert.deepEqual(task.snapshot(),paused);
    assert.equal(paused.status,'paused');
  }
});

test('a legacy listener never interprets a scoped token as a bin',async()=>{
  const {armInterrupt,applyInstruction}=await plugin();
  const {task}=fixture();
  const feed=armInterrupt(task,0,0);
  feed(loud,0);
  const ticket=feed(loud,20);
  await assert.rejects(applyInstruction(task,ticket,'next:B',()=>assert.fail()),/Invalid voice/);
  assert.equal(task.snapshot().status,'paused');
});

test('numbered redirects preserve earlier edits, untouched picks and the original order numbers',async()=>{
  const {armInterrupt,applyInstruction}=await plugin();
  const {task,run}=fixture(orders());
  const delivered=[];
  const complete=()=>run(step=>{
    if(step.kind==='deposit')delivered.push([step.order,step.bin]);
  });
  async function interrupt(){
    const index=task.snapshot().next;
    const feed=armInterrupt(task,index,task.stepAt(index).item,{queued:true});
    let ticket;
    await assert.rejects(run(()=>{feed(loud,0);ticket=feed(loud,20)}),/Superseded/);
    return ticket;
  }
  const readback=(_,ctx)=>ctx.state==='confirmed'?'confirmed':'absent';
  const ids=()=>task.snapshot().steps.map(s=>s.step_id);
  const original=ids();
  await complete();
  const first=await interrupt();
  for(const intent of ['order3:B','order0:B','order041:B','order41:D']){
    await assert.rejects(applyInstruction(task,first,intent,()=>assert.fail()),/Unknown|Invalid/);
  }
  await assert.rejects(applyInstruction(task,first,'order41:C',(_,ctx)=>
    ctx.state==='confirmed'?'confirmed':'unknown'),/still unknown/);
  assert.deepEqual(ids(),original);
  assert.equal(await applyInstruction(task,first,'order41:C',readback),'order_redirected');
  assert.deepEqual(ids().slice(0,5),original.slice(0,5));
  const last=ids()[5];
  assert.notEqual(last,original[5]);
  const second=await interrupt();
  await assert.rejects(applyInstruction(task,first,'order7:B',readback),/Superseded/);
  assert.equal(await applyInstruction(task,second,'order7:B',readback),'order_redirected');
  assert.equal(ids()[5],last);
  await complete();
  await complete();
  const third=await interrupt();
  await assert.rejects(applyInstruction(task,third,'order20:B',readback),/completed/);
  assert.equal(await applyInstruction(task,third,'order41:A',readback),'order_redirected');
  while(task.snapshot().next!==null)await complete();
  assert.deepEqual(delivered,[[20,'A'],[7,'B'],[41,'A']]);
  assert.deepEqual(ids().filter((_,i)=>i%2===0),original.filter((_,i)=>i%2===0));
});

test('numbered orders cannot skip a broken pair or bind a duplicate item or order',async()=>{
  const {armInterrupt}=await plugin();
  for(const change of [
    p=>p.pop(),p=>p[2].kind='wait',p=>p[2].order=19,p=>p[3].item=4,
    p=>p[4].order=p[5].order=7,p=>p[4].item=p[5].item=0,p=>p[4].order=p[5].order=0
  ]){
    const plan=orders();change(plan);
    const {task,run}=fixture(plan);
    await run(()=>{});
    assert.throws(()=>armInterrupt(task,1,0,{queued:true}),/Invalid order queue/);
  }
});

test('takeover during next-order readback leaves both original destinations intact',async()=>{
  const {armInterrupt,applyInstruction}=await plugin();
  const task=new TaskState({plan:[{kind:'deposit',item:0,bin:'A'},
    {kind:'pick',item:5},{kind:'deposit',item:5,bin:'C',order:'blue'}]});
  const original=task.snapshot().steps.map(s=>s.step_id);
  const feed=armInterrupt(task,0,0,{scoped:true});
  let ticket;
  await assert.rejects(task.run({generation:task.generation,index:0,
    queue:{generation:task.generation,invalidate(){},dispatch:(_,i,fn)=>fn(null,()=>{},()=>{})},
    execute(){feed(loud,0);ticket=feed(loud,20)},verify:()=>true}),/Superseded/);
  await assert.rejects(applyInstruction(task,ticket,'next:B',async()=>{
    task.takeover();
    return 'absent';
  }),/Superseded/);
  assert.deepEqual(task.snapshot().steps.map(s=>s.step_id),original);
  assert.equal(task.snapshot().status,'takeover');
  const copy=task.stepAt(2);
  copy.bin='B';
  assert.equal(task.stepAt(2).bin,'C');
  assert.equal(task.stepAt(0).bin,'A');
});

test('scoped readback decides whether to finish the held parcel or skip an observed release',async()=>{
  const {armInterrupt,applyInstruction}=await plugin();
  for(const [intent,effect,disposition,remaining] of [
    ['next:B','absent','next_redirected',['A','B']],
    ['next:B','confirmed','next_redirected',['B']],
    ['current:C','absent','redirected',['C','A']],
    ['current:C','confirmed','too_late',['A']]
  ]){
    const {task,run}=fixture([{kind:'deposit',item:0,bin:'A',order:'red'},
      {kind:'pick',item:5},{kind:'deposit',item:5,bin:'A',order:'blue'}]);
    const ids=task.snapshot().steps.map(s=>s.step_id);
    const feed=armInterrupt(task,0,0,{scoped:true});
    let ticket;
    await assert.rejects(run(()=>{feed(loud,0);ticket=feed(loud,20)}),/Superseded/);
    const paused=task.snapshot();
    assert.equal(await applyInstruction(task,ticket,'unclear'),'paused');
    for(const invalid of ['B','all:B','next:D']){
      await assert.rejects(applyInstruction(task,ticket,invalid,()=>assert.fail()),/Invalid voice/);
    }
    await assert.rejects(applyInstruction(task,ticket,intent,()=> 'unknown'),/still unknown/);
    assert.deepEqual(task.snapshot(),paused);
    assert.equal(await applyInstruction(task,ticket,intent,()=>effect),disposition);
    await assert.rejects(applyInstruction(task,ticket,intent,()=>effect),/Superseded/);
    const changed=task.snapshot().steps.flatMap((s,i)=>ids[i]===s.step_id?[]:[i]);
    assert.deepEqual(changed,disposition==='too_late'?[]:intent==='next:B'?[2]:[0]);
    const bins=[];
    while(task.snapshot().next!==null)await run(step=>{
      if(step.kind==='pick')return assert.equal(step.item,5);
      assert.equal(step.order,step.item===0?'red':'blue');
      bins.push(step.bin);
    });
    assert.deepEqual(bins,remaining);
    assert.equal(task.snapshot().status,'complete');
  }
});
