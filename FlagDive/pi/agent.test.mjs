import test from 'node:test';
import assert from 'node:assert/strict';
import {createAgentRuntime} from './agent.mjs';

const desktop={device:'editor',kind:'read',ttl_ms:100};
const arm={device:'arm',kind:'pick',ttl_ms:100};
const located={...arm,space:'camera_px',target:'parcel'};
const event=(task,kind,extra={})=>{
  const {task_id,revision,generation}=task.snapshot();
  return {task_id,revision,generation,kind,...extra};
};

function fixture(options={}){
  const writes=[],stops=[];
  const state={time:1,frame:'frame-1',granted:true,effect:'confirmed',muted:0};
  const adapter={
    dispatch(args,ctx){
      ctx.guard();
      writes.push(ctx.action);
      ctx.accepted();
      return {done:true};
    },
    verify(reply,ctx){ctx.observed();return reply.done},
    readback(){return state.effect},
    stop(action){stops.push(action.action_id)}
  };
  const editor={...adapter,type:'computer',actions:['read','write']};
  const robot={...adapter,type:'robot',actions:['pick','place'],
    currentObservation:()=>({id:state.frame,captured_ms:0,expires_ms:70}),
    locate:({device,target,space,observation})=>({device,target,space,observation_id:observation.id,
      captured_ms:0,expires_ms:40,coordinates:[11,22],uncertainty:2})};
  const runtime=createAgentRuntime({devices:{editor,arm:robot},now:()=>state.time,
    authorize:()=>state.granted,stopSpeech:()=>state.muted++,...options});
  return {runtime,writes,stops,state,editor,robot};
}

test('a verified prefix binds device, step, revision, fresh action ID and dependencies',async()=>{
  const {runtime,writes}=fixture();
  const task=runtime.start([desktop,arm,{...desktop,kind:'write'}]);
  for(let i=0;i<3;i++)await task.run();
  const s=task.snapshot();
  assert.equal(s.status,'complete');
  assert.equal(new Set(writes.map(a=>a.action_id)).size,3);
  for(const [i,a] of writes.entries()){
    assert.deepEqual(a.depends_on,s.steps.slice(0,i).map(step=>step.step_id));
    assert.equal(a.task_id,s.task_id);
    assert.equal(a.step_id,s.steps[i].step_id);
    assert.deepEqual(task.receipts().filter(r=>r.action_id===a.action_id).map(r=>r.state),
      ['dispatched','accepted','observed','verified']);
  }
  await assert.rejects(task.run(),/unavailable/);
});

test('a decision cannot supply an action ID, switch devices, grant itself authority or reuse an old plan',async()=>{
  const {runtime,state,writes}=fixture();
  const task=runtime.start([desktop]);
  for(const extra of [{action_id:'duplicate'},{device:'arm'},{kind:'write'},{authorized:true},{revision:0}]){
    await assert.rejects(task.run(()=>({kind:'read',args:{},...extra})),/Invalid decision/);
  }
  state.granted=false;
  await assert.rejects(task.run(),/denied/);
  await task.control(event(task,'pause'));
  await assert.rejects(task.control(event(task,'resume',{authorized:true})),/denied/);
  assert.equal(writes.length,0);
});

test('acknowledgements, transcripts and stopping speech do not change motion or grant writes',async()=>{
  const {runtime,state,stops,writes}=fixture();
  const task=runtime.start([desktop]);
  const before=task.snapshot();
  for(const name of ['query','ack','transcript','stop_speech']){
    assert.deepEqual(await task.control(event(task,name,{text:'cancel'})),before);
  }
  assert.equal(state.muted,1);
  assert.deepEqual([writes,stops],[[],[]]);
  await assert.rejects(task.control(event(task,'pause',{task_id:'another'})),/Superseded/);
});

test('revision and generation change independently; replacing one pending step preserves verified IDs',async()=>{
  const {runtime}=fixture();
  const task=runtime.start([desktop,arm]);
  await task.run();
  const initial=task.snapshot();
  await task.control(event(task,'pause'));
  assert.equal(task.snapshot().revision,0);
  const stale=event(task,'cancel');
  const next=await task.control(event(task,'revise',{from:1,remove:1,steps:[{...arm,kind:'place'}]}));
  assert.equal(next.revision,1);
  assert.equal(next.steps[0].step_id,initial.steps[0].step_id);
  assert.notEqual(next.steps[1].step_id,initial.steps[1].step_id);
  await assert.rejects(task.control(stale),/Superseded/);
  await task.control(event(task,'pause'));
  const resumed=await task.control(event(task,'resume'));
  assert.equal(resumed.generation,2);
  assert.equal(resumed.revision,1);
  await task.run();
  assert.equal(task.snapshot().status,'complete');
});

test('a late locator, new observation or expired proposal cannot dispatch',async()=>{
  const {runtime,robot,state,writes}=fixture();
  const task=runtime.start([located]);
  const pending=Promise.withResolvers();
  const locate=robot.locate;
  robot.locate=async input=>{await pending.promise;return locate(input)};
  const old=task.run();
  await task.control(event(task,'pause'));
  await task.control(event(task,'resume'));
  pending.resolve();
  await assert.rejects(old,/Superseded/);
  await assert.rejects(task.run(({kind})=>{
    state.frame='new';
    return {kind,args:{}};
  }),/observation/);
  await assert.rejects(task.run(({kind})=>{
    state.time=40;
    return {kind,args:{}};
  }),/Expired/);
  assert.equal(writes.length,0);
});

test('grounding is bound to target, observation, device, time and dimensionality',async()=>{
  const {runtime,robot,writes}=fixture();
  const locate=robot.locate;
  assert.throws(()=>runtime.start([{...located,space:'screen_px'}]),/coordinate/);
  for(const extra of [{space:'robot_mm'},{device:'editor'},{target:'other'},{coordinates:[1,2,3]},
      {coordinates:[NaN,2]},{uncertainty:-1},{expires_ms:77},{captured_ms:1},{observation_id:'old'}]){
    robot.locate=input=>({...locate(input),...extra});
    await assert.rejects(runtime.start([located]).run(),/grounding/);
  }
  assert.equal(writes.length,0);
  robot.locate=locate;
  await runtime.start([located]).run(({kind,location})=>{
    assert.deepEqual(location.coordinates,[11,22]);
    return {kind,args:{}};
  });
  assert.equal(writes[0].observation_id,'frame-1');
});

test('one writer across sessions, immediate stop and quarantined late success on cancellation',async()=>{
  const scope={};
  const {runtime,robot,stops}=fixture({scope});
  const other=fixture({scope}).runtime.start([desktop]);
  const gate=Promise.withResolvers(),started=Promise.withResolvers();
  const task=runtime.start([arm,desktop]);
  robot.dispatch=async (_,ctx)=>{
    started.resolve(ctx.action.action_id);
    await gate.promise;
    ctx.accepted();
    return {held:true};
  };
  const writing=task.run();
  const actionId=await started.promise;
  await assert.rejects(other.run(),/writer busy/);
  await task.control(event(task,'cancel'));
  assert.deepEqual(stops,[actionId]);
  await assert.rejects(other.run(),/writer busy/);
  gate.resolve();
  await assert.rejects(writing,/Superseded/);
  assert.equal(task.snapshot().confirmed,0);
  assert.equal(task.snapshot().status,'cancelled');
  assert.deepEqual(task.lateReply(actionId),{held:true});
  assert.deepEqual(task.receipts().map(e=>e.state),['dispatched','late_acceptance','late_reply','unknown']);
  assert(!JSON.stringify(task.receipts()).includes('held'));
  await other.run();
});

test('unknown blocks the dependent write and only a definite readback can resolve it',async()=>{
  for(const effect of ['absent','confirmed']){
    const {runtime,robot,state,writes}=fixture();
    const task=runtime.start([arm,desktop]);
    robot.verify=(_,ctx)=>{ctx.observed();return false};
    await assert.rejects(task.run(),/Effect not verified/);
    assert.equal(task.snapshot().steps[0].state,'unknown');
    state.effect='unknown';
    await assert.rejects(task.control(event(task,'resume')),/unknown/);
    await assert.rejects(task.run(),/unavailable/);
    state.effect=effect;
    const result=await task.control(event(task,'resume'));
    assert.equal(result.next,effect==='absent'?0:1);
    assert.equal(writes.length,1);
  }
});

test('a device must explicitly acknowledge and independently observe each operation',async()=>{
  const {runtime,robot}=fixture();
  robot.verify=()=>true;
  await assert.rejects(runtime.start([arm]).run(),/Effect not verified/);
  robot.dispatch=()=>({done:true});
  await assert.rejects(runtime.start([arm]).run(),/Missing device acceptance/);
});

test('revoked permission after an async lookup prevents the device effect',async()=>{
  const {runtime,robot,state,writes}=fixture();
  robot.dispatch=async (_,ctx)=>{
    await Promise.resolve();
    state.granted=false;
    ctx.guard();
    writes.push('forbidden');
  };
  await assert.rejects(runtime.start([arm]).run(),/denied/);
  assert.deepEqual(writes,[]);
});

test('readback shares the writer and takeover revokes its in-flight result',async()=>{
  const {runtime,robot}=fixture();
  const task=runtime.start([arm,desktop]), other=runtime.start([desktop]);
  await task.run();
  await task.control(event(task,'pause'));
  const gate=Promise.withResolvers();
  robot.readback=()=>gate.promise;
  const resuming=task.control(event(task,'resume'));
  await assert.rejects(other.run(),/writer busy/);
  await task.control(event(task,'takeover'));
  gate.resolve('confirmed');
  await assert.rejects(resuming);
  assert.equal(task.snapshot().status,'takeover');
  await other.run();
});

test('a saved device context cannot submit effects in verification or after completion',async()=>{
  const {runtime,robot}=fixture();
  let old;
  robot.dispatch=(_,ctx)=>{old=ctx;ctx.accepted();return {}};
  robot.verify=(_,ctx)=>{
    assert.throws(old.guard,/Expired agent executor/);
    ctx.observed();
    return true;
  };
  await runtime.start([arm]).run();
  assert.throws(old.guard,/Expired agent executor/);
});

test('revoking resume permission while reading back leaves the effect unknown',async()=>{
  const {runtime,robot,state}=fixture();
  const task=runtime.start([arm,desktop]);
  robot.verify=()=>false;
  await assert.rejects(task.run(),/Effect not verified/);
  robot.readback=async()=>{state.granted=false;return 'confirmed'};
  await assert.rejects(task.control(event(task,'resume')),/Control denied/);
  assert.equal(task.snapshot().steps[0].state,'unknown');
  assert.equal(task.snapshot().status,'paused');
  assert.equal(task.receipts().at(-1).state,'unknown');
});

for(const kind of ['revise','append']){
  test(kind+' cannot resume a paused task without an explicit grant',async()=>{
    let resume=false;
    const {runtime,writes}=fixture({authorize:request=>
      request.type==='action'||request.event.kind!=='resume'||resume});
    const task=runtime.start([arm]);
    await task.control(event(task,'pause'));
    const edit=kind==='append'?{steps:[desktop]}:{from:0,remove:1,steps:[desktop]};
    const after=await task.control(event(task,kind,edit));
    assert.equal(after.status,'paused');
    assert.equal(after.next,null);
    await assert.rejects(task.run(),/unavailable/);
    await assert.rejects(task.control(event(task,'resume')),/Control denied/);
    await assert.rejects(task.run(),/unavailable/);
    assert.equal(writes.length,0);
    resume=true;
    await task.control(event(task,'resume'));
    await task.run();
    assert.equal(writes.length,1);
    assert.equal(writes[0].revision,1);
    assert.equal(writes[0].kind,kind==='append'?'pick':'read');
  });
}

test('an asynchronous stop keeps the writer after the old dispatch settles',async()=>{
  const scope={};
  const {runtime,robot}=fixture({scope});
  const other=fixture({scope}).runtime.start([arm]);
  const stopping=Promise.withResolvers(),started=Promise.withResolvers(),reply=Promise.withResolvers();
  const task=runtime.start([arm]);
  let called=false;
  robot.stop=()=>{called=true;return stopping.promise};
  robot.dispatch=(_,ctx)=>{ctx.accepted();started.resolve();return reply.promise};
  const result=assert.rejects(task.run(),/Superseded/);
  await started.promise;
  await task.control(event(task,'pause'));
  assert.equal(called,true);
  reply.resolve({done:true});
  await new Promise(resolve=>setImmediate(resolve));
  try{
    await assert.rejects(other.run(),/writer busy/);
    await assert.rejects(task.control(event(task,'resume')),/writer busy/);
  }finally{stopping.resolve();await result}
  await other.run();
});

test('a failed device stop blocks other submissions in the same scope',async()=>{
  for(const stop of [()=>false,()=>{throw Error('stop failed')},async()=>{throw Error('stop failed')}]){
    const scope={};
    const {runtime,robot}=fixture({scope});
    robot.stop=stop;
    robot.verify=()=>false;
    const task=runtime.start([arm]);
    await assert.rejects(task.run(),/Effect not verified/);
    assert(task.receipts().some(r=>r.state==='stop_failed'));
    await assert.rejects(task.control(event(task,'resume')),/stop failed/);
    await assert.rejects(fixture({scope}).runtime.start([arm]).run(),/stop failed/);
  }
});
