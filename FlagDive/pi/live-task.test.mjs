import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveTask} from './live-task.mjs';
import {miniForeground,skyDecision,mossRunner} from './live-adapters.mjs';
import {Realtime,model} from '../solo/realtime.cjs';

const step={device:'editor',kind:'click',objective:'Choose',ttl_ms:3000,constraints:{target:'one',color:'red'}};
const propose=({kind,step})=>({kind,args:step.constraints});
function fixture({device={},decide=propose,authorize=()=>true,plan=[step,step]}={}){
  const log={writes:[],stopped:0,muted:0};
  const adapter={type:'computer',actions:['click'],
    dispatch(args,ctx){ctx.guard();ctx.accepted();log.writes.push(args)},
    verify(_,ctx){ctx.observed();return true},stop(){log.stopped++},readback(){return 'confirmed'},...device};
  const task=createLiveTask({plan,devices:{editor:adapter},scope:{},decide,authorize,stopSpeech(){log.muted++}});
  return {task,log,run:()=>task.drive(task.token()),send:(kind,args)=>task.control({...task.token(),kind,...args})};
}

test('a real Realtime function-call channel can query while an offline decision waits',async()=>{
  const d=Promise.withResolvers(),entered=Promise.withResolvers();
  const f=fixture({async decide(ctx){entered.resolve();await d.promise;return propose(ctx)}});
  const running=f.run();
  assert.equal(f.run(),running);
  await entered.promise;
  const messages=[],replies=[];
  const options=miniForeground(f.task,{respond:(id,r)=>{voice.respond(id,r);replies.push(r)}});
  const voice=new Realtime({...options,transport:()=>{throw Error('unexpected connection')},emit(){}});
  voice.post=packet=>messages.push(packet);
  voice.state='connecting';
  voice.event({type:'session.created',session:{model}});
  const {session}=messages.shift();
  assert.deepEqual(session.tools.map(t=>t.name),['background_task']);
  assert.equal(session.sglang.stack_frames,10);
  voice.arm=()=>{};
  voice.event({type:'session.updated',session:{...session,model,
    audio:{input:{format:{rate:16000}},output:{format:{rate:24000}}},
    sglang:{granted:{native_full_duplex:true,native_unit_ms:1000,
      input_image_format:{types:['image/jpeg'],max_stack_frames:10,max_frames_per_unit:10}}}}});
  assert.equal(voice.state,'ready');
  const call=kind=>voice.event({type:'response.function_call_arguments.done',name:'background_task',
    arguments:JSON.stringify({kind}),call_id:kind});
  for(const kind of ['ack','aside','unrelated','transcript'])assert.equal((await f.send(kind)).status,'active');
  call('query');call('stop_speech');call('resume');
  await new Promise(r=>setImmediate(r));
  assert.equal(f.log.muted,1);
  assert.equal(messages.length,3);
  assert.deepEqual(replies.find(r=>r.total),{ok:true,status:'active',confirmed:0,total:2});
  assert.ok(replies.some(r=>!r.ok));
  assert.ok(!JSON.stringify(messages).includes('red'));
  d.resolve();
  assert.equal((await running).confirmed,2);
  assert.equal(f.log.writes.length,2);
  assert.throws(()=>new Realtime({...options,transport:()=>{},tools:[{name:'click'}]}),/policy/);
});

test('late decision cannot overwrite corrections or a verified prefix',async()=>{
  const d=Promise.withResolvers(),pending=Promise.withResolvers();
  let blocked=false;
  const f=fixture({async decide(ctx){
    if(ctx.task.confirmed&&!blocked){blocked=true;pending.resolve(ctx.signal);await d.promise}
    return propose(ctx);
  }});
  const stale=f.task.token(),old=f.run(),signal=await pending.promise;
  const pause=f.send('pause');
  assert.ok(signal.aborted);
  const state=await pause;
  const change={step_id:state.steps[1].step_id,patch:{target:'two'}};
  await assert.rejects(f.send('revise',{...change,step_id:state.steps[0].step_id}));
  await assert.rejects(f.send('revise',{...change,patch:{device:'robot'}}));
  const updated=await f.send('revise',change);
  assert.equal(updated.status,'paused');
  assert.equal(updated.revision,1);
  await assert.rejects(f.send('revise',change));
  await assert.rejects(f.task.control({...stale,kind:'resume'}));
  await f.send('resume');
  assert.equal((await f.run()).status,'complete');
  d.resolve();await old;
  assert.deepEqual(f.log.writes,[step.constraints,{target:'two',color:'red'}]);
  assert.deepEqual(f.task.receipts().filter(r=>r.state==='verified').map(r=>r.revision),[0,1]);
});

test('in-flight write requires independent readback before resuming',async()=>{
  const d=Promise.withResolvers(),start=Promise.withResolvers();
  let proof='unknown',writes=0;
  const f=fixture({device:{dispatch(_,ctx){ctx.guard();writes++;ctx.accepted();start.resolve();return d.promise},
    readback:()=>proof}});
  const old=f.run();await start.promise;
  await f.send('pause');
  assert.equal(f.log.stopped,1);
  await assert.rejects(f.send('resume'),/busy/);
  d.resolve();await old;
  assert.ok(f.task.receipts().some(e=>e.state==='late_reply'));
  await assert.rejects(f.send('resume'),/unknown/);
  proof='confirmed';
  assert.equal((await f.send('resume')).confirmed,1);
  await f.run();
  assert.equal(writes,2);
});

test('takeover and denied control never auto-resume',async()=>{
  const f=fixture({authorize:()=>false});
  await f.send('takeover');
  await assert.rejects(f.send('resume'),/denied/);
  assert.throws(f.run);
  await f.task.emergencyStop();
  assert.equal(f.task.snapshot().status,'cancelled');
  assert.equal(f.log.writes.length,0);
});

test('SkyCUA v1 mock rejects stale frames, foreign replies, terminal and repeated writes',async()=>{
  for(const variant of ['ok','moved','foreign','terminal','repeat','batch']){
    let valid=true;
    const decide=skyDecision({observe:()=>({id:'a',png:Buffer.from('mock'),width:3,height:4}),
      isCurrent:id=>valid&&id==='a',act:async body=>{
        assert.equal(body.version,1);assert.match(body.task,/red/);
        valid=variant!=='moved';
        const a={kind:'click',point:[.25,.5],repeat:variant==='repeat'?2:1};
        return {version:1,request_id:variant==='foreign'?'x':body.request_id,status:'ok',
          plan:{coordinate_protocol:'normalized_0_1',actions:variant==='batch'?[a,a]:[a],terminal:variant==='terminal'?'finished':null}};
      }});
    const f=fixture({plan:[step],decide});
    if(variant==='ok')assert.equal((await f.run()).status,'complete');
    else {await assert.rejects(f.run(),/proposal/);assert.equal(f.task.snapshot().status,'paused')}
    assert.equal(f.log.writes.length,Number(variant==='ok'));
  }
});

const delegated={sessionId:'session',delegationId:'job',objective:'choose',context:[],purpose:'task'};
test('MOSS client TaskRunner only reports verified counts and never repeats a delegation',async()=>{
  const f=fixture(),messages=[],run=mossRunner(async()=>f.task);
  const ctx={signal:new AbortController().signal,reportProgress:(...args)=>messages.push(args)};
  assert.equal(await run(delegated,ctx),'Verified 2/2');
  assert.deepEqual(messages,[['Verified 1/2',{spoken:false}]]);
  await assert.rejects(run(delegated,ctx),/duplicate/);
  assert.equal(f.log.writes.length,2);
});

test('MOSS abort stops the writer and suppresses stale progress',async()=>{
  const d=Promise.withResolvers(),started=Promise.withResolvers(),a=new AbortController(),messages=[];
  const f=fixture({device:{dispatch(_,ctx){ctx.guard();ctx.accepted();started.resolve();return d.promise}}});
  const res=mossRunner(()=>f.task)(delegated,{signal:a.signal,reportProgress:x=>messages.push(x)});
  await started.promise;a.abort();
  assert.equal(f.log.stopped,1);
  d.resolve();
  await assert.rejects(res,/Cancelled/);
  assert.deepEqual(messages,[]);
  assert.equal(f.task.snapshot().status,'cancelled');
});

test('a foreground correction waits for the old decision and cannot self-resume',async()=>{
  const started=Promise.withResolvers();
  const f=fixture({async decide(ctx){
    if(ctx.task.generation===0){
      started.resolve();
      await new Promise(r=>ctx.signal.addEventListener('abort',r,{once:true}));
    }
    return propose(ctx);
  }});
  const front=miniForeground(f.task,{respond:(_,r)=>r,onCorrection:(text,state)=>({
    step_id:state.steps[0].step_id,patch:{target:text}
  })});
  const run=f.run();await started.promise;
  const ask=(kind,change)=>front.onCall('a','background_task',{kind,change});
  assert.equal((await ask('revise','three')).status,'paused');
  await run;
  assert.equal((await ask('cancel')).ok,false);
  assert.equal(f.log.writes.length,0);
  await f.send('resume');
  await f.run();
  assert.deepEqual(f.log.writes,[{target:'three',color:'red'},step.constraints]);
});

test('MOSS cancellation waits for the device stop hook, never for playback',async()=>{
  const release=Promise.withResolvers(),started=Promise.withResolvers(),a=new AbortController();
  const f=fixture({device:{dispatch(_,ctx){
    ctx.accepted();started.resolve();
    return new Promise(r=>ctx.signal.addEventListener('abort',r,{once:true}));
  },stop:()=>release.promise}});
  let exited=false;
  const p=mossRunner(()=>f.task)(delegated,{signal:a.signal,reportProgress:()=>true}).finally(()=>{exited=true});
  await started.promise;
  a.abort();
  await new Promise(r=>setImmediate(r));
  assert.equal(exited,false);
  release.resolve(true);
  await assert.rejects(p,/Cancelled/);
});

test('no late MOSS preparation starts a cancelled delegation',async()=>{
  const f=fixture(),prepared=Promise.withResolvers(),a=new AbortController();
  const p=mossRunner(()=>prepared.promise)(delegated,{signal:a.signal,reportProgress:()=>true});
  a.abort();prepared.resolve(f.task);
  await assert.rejects(p,/abort/i);
  assert.equal(f.log.writes.length,0);
});

test('local interrupt retires a blocked decision synchronously even without a model reply',async()=>{
  const entered=Promise.withResolvers(),d=Promise.withResolvers();
  const f=fixture({async decide(ctx){entered.resolve(ctx.signal);await d.promise;return propose(ctx)}});
  const running=f.run(),signal=await entered.promise;
  const pause=f.task.interrupt();
  assert.equal(signal.aborted,true);
  assert.equal(f.log.muted,1);
  await pause;
  await f.task.emergencyStop();
  assert.equal(f.task.snapshot().status,'cancelled');
  d.resolve();await running;
  assert.deepEqual(f.log.writes,[]);
});

test('takeover during pending correction invalidates the edit grant',async()=>{
  const edit=Promise.withResolvers(),started=Promise.withResolvers();
  const f=fixture();
  const front=miniForeground(f.task,{respond:(_,r)=>r,onCorrection:(_,state)=>{
    started.resolve(state.steps[0].step_id);return edit.promise;
  }});
  const pending=front.onCall('x','background_task',{kind:'revise',change:'green'});
  const step_id=await started.promise;
  await f.send('takeover');
  edit.resolve({step_id,patch:{color:'green'}});
  assert.equal((await pending).ok,false);
  assert.equal(f.task.snapshot().status,'takeover');
  assert.equal(f.task.snapshot().revision,0);
});
