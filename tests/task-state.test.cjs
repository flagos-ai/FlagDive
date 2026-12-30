'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {TaskState}=require('../FlagDive/solo/task-state.cjs');
const {Generations}=require('../FlagDive/solo/turns.cjs');
const {Receipts}=require('../FlagDive/solo/receipts.cjs');

function fixture(plan=[{kind:'focus',target:'A'},{kind:'type',text:'B'}]){
  const turns=new Generations(),task=new TaskState({turns,plan}),writes=[];
  const driver={app:'A',windowId:4,check:async()=>({window_id:4}),
    mark:()=>({id:1,app:'A',captured:performance.now()})};
  function next(options={}){
    const {generation,next:index}=task.snapshot();
    const queue=new Receipts({driver,note:()=>{},guard:()=>turns.guard(generation)});
    queue.generation=generation;
    return {generation,index,queue,execute:async step=>{writes.push(step);return {id:4}},
      verify:async(step,reply,ctx)=>reply.id===4&&ctx.frame.app==='A',...options};
  }
  const resume=readback=>task.resume({generation:turns.id,authorized:true,readback});
  const states=()=>task.snapshot().steps.map(item=>item.state);
  return {task,turns,driver,writes,next,resume,states};
}

test('only ordered, independently verified effects count toward progress',async()=>{
  for(const plan of [[],[{}],[{kind:''}],Array(1)])assert.throws(()=>new TaskState({plan}));
  const plan=[{kind:'focus',target:'A'},{kind:'type',text:'B'}];
  const {task,next,writes,states}=fixture(plan);
  plan[0].target='other';
  const first=next();
  await assert.rejects(task.run({...first,index:1}),/unavailable/);
  await assert.rejects(task.run({...first,verify:null}),/verifier/);
  await task.run(first);
  await assert.rejects(task.run(first),/unavailable/);
  assert.deepEqual(states(),['confirmed','pending']);
  assert.equal(task.snapshot().confirmed,1);
  assert.equal(writes[0].target,'A');
  await task.run(next());
  assert.equal(task.snapshot().status,'complete');
  assert.equal(task.snapshot().next,null);
  await assert.rejects(task.run(next()));
  assert.equal(writes.length,2);
});

test('interruption during preflight leaves the step pending and retires old commands',async()=>{
  const {task,driver,states,writes,next,resume}=fixture();
  const step=next();
  driver.check=async()=>{task.pause();return {window_id:4}};
  await assert.rejects(task.run(step));
  assert.equal(step.queue.cancelled,'paused');
  assert.deepEqual(states(),['pending','pending']);
  assert.equal(writes.length,0);
  await assert.rejects(task.resume({generation:1,authorized:'yes',readback:assert.fail}),/authorization/);
  await resume(assert.fail);
  await assert.rejects(task.run(step),/Superseded/);
});

test('takeover fences in-flight writes until settlement and readback, even on a late success',async()=>{
  const {task,next,resume,states}=fixture();
  const started=Promise.withResolvers(),native=Promise.withResolvers();
  const command=next({execute:(_,ctx)=>{started.resolve(ctx);return native.promise},verify:assert.fail});
  const work=task.run(command);
  const ctx=await started.promise;
  assert.deepEqual(states(),['executing','pending']);
  await assert.rejects(task.run(command),/unavailable/);
  task.takeover();
  assert.equal(ctx.signal.aborted,true);
  assert.throws(ctx.guard,/Superseded/);
  assert.deepEqual(states(),['unknown','pending']);
  await assert.rejects(resume(assert.fail),/Cannot resume/);
  native.resolve({ok:true});
  await assert.rejects(work,/Superseded/);
  await assert.rejects(resume(()=>'unknown'),/still unknown/);
  assert.equal(task.snapshot().status,'takeover');
  const result=await resume((step,ctx)=>{
    assert.equal(step.kind,'focus');
    assert.equal(ctx.state,'unknown');
    return 'confirmed';
  });
  assert.equal(result.next,1);
  await assert.rejects(task.run(command),/Superseded/);
  await task.run(next());
  assert.equal(task.snapshot().status,'complete');
});

test('readback must match every earlier effect before allowing an explicit retry',async()=>{
  const {task,next,resume,states,writes}=fixture();
  await task.run(next());
  await assert.rejects(task.run(next({verify:()=>({ok:true})})),/not verified/);
  assert.deepEqual(states(),['confirmed','unknown']);
  await assert.rejects(resume(()=>'absent'),/changed/);
  assert.equal(task.snapshot().next,null);
  const checked=[];
  const result=await resume((step,ctx)=>{
    checked.push(ctx.index);
    assert.equal(ctx.receipt.id,4);
    return ctx.index===0?'confirmed':'absent';
  });
  assert.deepEqual(checked,[0,1]);
  assert.equal(result.next,1);
  assert.equal(writes.length,2);
  await task.run(next());
  assert.equal(writes.length,3);
});

test('a lost native receipt can be reconciled as complete without replay',async()=>{
  const {task,next,resume}=fixture([{kind:'type'}]);
  await assert.rejects(task.run(next({execute:()=>{throw Error('lost reply')}})),/lost reply/);
  assert.equal(task.snapshot().status,'paused');
  await assert.rejects(task.run(next()),/unavailable/);
  assert.equal((await resume(()=>'confirmed')).status,'complete');
});

test('an acknowledgement without a native verification cannot advance a plan',async()=>{
  const {task,next,states}=fixture();
  const command=next();
  command.queue.dispatch=async()=>({ok:true});
  await assert.rejects(task.run(command),/Missing independent verification/);
  assert.deepEqual(states(),['pending','pending']);
});

test('a late verifier cannot confirm an interrupted step',async()=>{
  const {task,next,states,resume}=fixture();
  const work=task.run(next({verify:()=>{task.pause();return true}}));
  await assert.rejects(work,/Superseded/);
  assert.deepEqual(states(),['unknown','pending']);
  await resume(()=>'absent');
  await assert.rejects(task.run(next({execute(){throw Error('lost reply')}})),/lost reply/);
  await resume((_,ctx)=>{
    assert.equal(ctx.receipt,undefined);
    return 'confirmed';
  });
});

test('external generation changes pause the plan and cancellation during recovery is final',async()=>{
  const {task,next,resume,turns,writes}=fixture();
  await task.run(next());
  turns.next('new request');
  assert.equal(task.snapshot().status,'paused');
  const read=Promise.withResolvers();
  const work=resume(()=>read.promise);
  await assert.rejects(resume(assert.fail),/Cannot resume/);
  task.cancel();
  read.resolve('confirmed');
  await assert.rejects(work,/Superseded/);
  task.pause();
  assert.equal(task.snapshot().status,'cancelled');
  await assert.rejects(resume(assert.fail));
  await assert.rejects(task.run(next()));
  assert.equal(writes.length,1);
});

test('query leaves the writer paused, revision keeps confirmed steps and unaffected suffix',async()=>{
  const {task,next,turns,writes}=fixture([{kind:'read'},{kind:'type'},{kind:'save'}]);
  await task.run(next());
  const old=task.snapshot();
  const paused=await task.control({kind:'pause',generation:0});
  assert.deepEqual(await task.control({kind:'query',generation:1}),paused);
  const change={generation:turns.id,kind:'revise',from:1,remove:1,authorized:true,
    steps:[{kind:'replace'}],readback:()=> 'confirmed'};
  await assert.rejects(task.control({...change,from:0}),/range/);
  await assert.rejects(task.control({...change,readback:()=> 'absent'}),/changed/);
  const revised=await task.control(change);
  assert.equal(revised.steps[0].step_id,old.steps[0].step_id);
  assert.equal(revised.steps[2].step_id,old.steps[2].step_id);
  assert.notEqual(revised.steps[1].step_id,old.steps[1].step_id);
  assert.equal(revised.task_id,old.task_id);
  await task.run(next());
  task.pause();
  const added=await task.control({...change,kind:'append',generation:turns.id,steps:[{kind:'check'}]});
  assert.deepEqual(added.steps.map(x=>x.kind),['read','replace','save','check']);
  assert.deepEqual(writes.map(x=>x.kind),['read','replace']);
  await task.control({kind:'cancel',generation:turns.id});
  await assert.rejects(task.control({...change,generation:turns.id,kind:'resume'}));
});
test('a late change confirmed during reconciliation may not be replayed',async()=>{
  const {task,next,turns}=fixture();
  await assert.rejects(task.run(next({execute(){throw Error('lost')}})));
  await assert.rejects(task.control({kind:'revise',from:0,remove:1,steps:[{kind:'write'}],
    generation:turns.id,authorized:true,readback:()=> 'confirmed'}),/Reconciled/);
  assert.equal(task.snapshot().confirmed,1);
  assert.equal(task.snapshot().status,'paused');
});
