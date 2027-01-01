'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {TaskState}=require('../FlagDive/solo/task-state.cjs');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');
const loud=Buffer.alloc(640,32),quiet=Buffer.alloc(640);
const plugin=()=>import('../FlagDive/plugins/robot/interrupt.mjs');

function fixture(){
  const task=new TaskState({plan:[{kind:'deposit',item:0,bin:'A'},{kind:'deposit',item:1,bin:'A'}]});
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
  }
  const s=new Realtime({...options,tools:[{name:'robot_instruction'}]});
  assert.throws(()=>s.screenshot('/9j/AA==',loud),/invalid voice media/);
  const camera=new Realtime({...options,scope:'robot',tools:[{name:'robot_point'}]});
  assert.throws(()=>camera.screenshot('/9j/AA==',Buffer.alloc(32000)),/invalid voice media/);
});
