'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createLocalPlanner}=require('../FlagDive/solo/local-planner.cjs');
const {createComputer}=require('../FlagDive/plugins/computer/index.cjs');
const env={FLAGDIVE_M4_LOCAL_VERIFIED:'1',FLAGDIVE_M4_ORIGIN:'https://10.0.0.4:8843'};
const first={name:'focus',target:'src'};
const response=(steps=[first])=>({model:'MiniMax-M4',choices:[{finish_reason:'stop',message:{content:JSON.stringify(steps)}}]});
async function fixture(request,enabled=true){
  const notes=[],log=[];
  const note=(type,data)=>notes.push({type,...data});
  const planner=enabled?createLocalPlanner({env,request,note}):undefined;
  const pc=await createComputer({root:'/lab',targets:{src:{path:'/lab/private.txt',app:'reader'}},note,planner,
    async invoke(root,r){
      log.push(r.action);
      return {app:r.app,path:r.path,ok:true,pid:4,window:'7',front:true,text:'secret',elements:[]};
    }});
  const signal=new AbortController().signal;
  const ask=reason=>planner.consult({pc,generation:0,signal,reason,brief:'find source',
    history:[{name:'observe',target:'src',ok:false,text:'secret',path:'/lab/private.txt'}]});
  return {pc,ask,notes,log,planner};
}
test('no network capability by default, no implicit old proxy or public endpoint',async()=>{
  const {pc}=await fixture(null,false);
  assert.equal(pc.declarations.some(t=>t.name==='request_plan'),false);
  assert.throws(()=>createLocalPlanner({env:{FLAGDIVE_M4_ORIGIN:env.FLAGDIVE_M4_ORIGIN}}));
  for(const origin of ['https://api.minimax.io:443','https://127.0.0.1:46335','https://1.1.1.1:8080',
    'https://10.1.2.3:2345/path','http://10.1.2.3:8080','https://10.2.3.4:65536'])
    assert.throws(()=>createLocalPlanner({env:{...env,FLAGDIVE_M4_ORIGIN:origin}}));
});
test('one bounded planning call, sanitized state, only first observation through Pi',async()=>{
  let sent;
  const {pc,ask,notes,log,planner}=await fixture(async(address,body)=>{
    sent=JSON.stringify(body);
    return response([first,{name:'observe',target:'src'}]);
  });
  assert.equal(pc.declarations.some(t=>t.name==='request_plan'),true);
  await assert.rejects(ask('normal'));
  assert.equal(planner.requests,0);
  assert.equal((await ask('blocked')).remaining.length,1);
  assert.doesNotMatch(sent,/private|secret|image|video|audio/);
  assert.deepEqual(log,['focus']);
  assert.ok(notes.some(n=>n.type==='pi.dispatch'&&n.name==='focus'));
  await assert.rejects(ask('complex'));
  assert.equal(planner.requests,1);
});
test('malformed plans, unknown targets and remote writes never reach the native executor',async()=>{
  for(const invalid of [[{name:'type',target:'src'}],[{...first,target:'unknown'}],[first,first],
    [{...first,text:'injected'}],[],[first,{name:'click',target:'src'}]]){
    const {ask,log}=await fixture(async()=>response(invalid));
    await assert.rejects(ask('complex'));
    assert.deepEqual(log,[]);
  }
});
test('takeover aborts an in-flight planner and invalidates even late successful responses',async()=>{
  const pending=Promise.withResolvers();
  let observed;
  const {pc,ask,log}=await fixture(async(_,body,signal)=>{observed=signal;return pending.promise});
  const waiting=ask('blocked');
  pc.takeover();
  assert.equal(observed.aborted,true);
  pending.resolve(response());
  await assert.rejects(waiting);
  assert.deepEqual(log,[]);
});

const {EventEmitter}=require('node:events');
const {runComputer}=require('../FlagDive/plugins/computer/session.cjs');
const {model}=require('../FlagDive/solo/realtime.cjs');
function silentTestWave(){
  const buffer=Buffer.alloc(32044);
  buffer.write('RIFF');buffer.writeUInt32LE(32036,4);buffer.write('WAVEfmt ',8);
  buffer.writeUInt32LE(16,16);buffer.writeUInt16LE(1,20);buffer.writeUInt16LE(1,22);
  buffer.writeUInt32LE(16000,24);buffer.writeUInt32LE(32000,28);
  buffer.writeUInt16LE(2,32);buffer.writeUInt16LE(16,34);
  buffer.write('data',36);buffer.writeUInt32LE(32000,40);
  return buffer;
}
function wire(){
  const ws=new EventEmitter();
  const packets=[];
  const emit=e=>ws.emit('message',Buffer.from(JSON.stringify(e)),false);
  Object.assign(ws,{readyState:1,bufferedAmount:0,terminate(){},
    send(line){packets.push(JSON.parse(line))}});
  function configure(actionOnly=false){
    emit({type:'session.created',session:{model}});
    const {tools,sglang}=packets[0].session;
    const format={max_stack_frames:60,max_frames_per_unit:10,max_bytes:524288,types:['image/jpeg']};
    emit({type:'session.updated',session:{model,tools,audio:{input:{format:{rate:16000}},
      output:{format:{rate:24000}}},sglang:{...sglang,granted:{native_full_duplex:true,native_unit_ms:1000,input_image_format:format,
        ...(actionOnly?{tool_result_receipts:true,sampling_parameters:['force_listen_count']}:{})}}}});
    return tools;
  }
  function call(id,name,args){emit({type:'response.function_call_arguments.done',call_id:id,name,arguments:JSON.stringify(args)})}
  function unit(n){emit({type:'sglang.unit.done',sglang:{media_time:{t_start_ms:n*1000,duration_ms:1000}}})}
  return {ws,packets,call,unit,configure,emit};
}
test('real-time call waits for the final unit and can only consult the opt-in planner once',async t=>{
  const {pc,planner,log}=await fixture(async()=>response());
  await pc.dispatch({id:'setup',name:'observe',args:{target:'src'},model:'test',generation:0});
  const stop=new AbortController(),w=wire(),outputs=[];
  const done=runComputer({pc,planner,signal:stop.signal,brief:'Read source',wav:silentTestWave(),
    targets:{src:'source'},transport:()=>w.ws,note(type,data){if(type==='tool_result')outputs.push(data)}});
  t.after(()=>stop.abort());
  const tools=w.configure();
  assert.ok(tools.some(x=>x.name==='request_plan'));
  assert.ok(tools.every(x=>!x.parameters.properties.target?.enum));
  w.call('p','request_plan',{reason:'blocked'});
  w.unit(0);
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(planner.requests,0);
  w.unit(1);
  for(let i=0;i<30&&!outputs.length;i++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(outputs[0].result.target,'src');
  // Initial observation, scheduler wakeup, foreground preflight, activation.
  assert.deepEqual(log,['observe','observe','observe','focus']);
  w.call('p2','request_plan',{reason:'complex'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(outputs[1].result.ok,false);
  assert.equal(planner.requests,1);
  stop.abort();
  await assert.rejects(done,/No verified/);
});
test('an early focus is dropped on takeover, with no access to planner in solo mode',async()=>{
  const {pc,log}=await fixture(null,false);
  const stop=new AbortController(),w=wire();
  const done=runComputer({pc,signal:stop.signal,brief:'Read source',wav:silentTestWave(),
    targets:{src:'source'},transport:()=>w.ws,note(){}});
  assert.equal(w.configure().some(x=>x.name==='request_plan'),false);
  w.call('early','focus',{target:'src'});
  stop.abort();
  await assert.rejects(done,/No verified/);
  assert.deepEqual(log,[]);
});
test('solo recovery rechecks AX and fences old calls, with one replan at most',async()=>{
  const {pc,log}=await fixture(null,false);
  await pc.dispatch({id:'initial',name:'observe',args:{target:'src'},model:'test',generation:0});
  const attempts=[],notes=[],controller=new AbortController();
  const done=runComputer({pc,signal:controller.signal,brief:'Read source',wav:silentTestWave(),recover:true,
    targets:{src:'source'},transport:()=>{const w=wire();attempts.push(w);return w.ws},
    note(type,data){notes.push({type,...data})}});
  attempts[0].configure();
  attempts[0].ws.emit('error',Error('invalid_function_call'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(attempts.length,2);
  attempts[1].configure();
  attempts[0].call('old','focus',{target:'src'});
  attempts[1].ws.emit('error',Error('invalid_function_call'));
  await assert.rejects(done,/No verified/);
  assert.equal(attempts.length,2);
  assert.equal(notes.filter(e=>e.type==='recovery').length,1);
  assert.equal(notes.filter(e=>e.type==='input'||e.type==='recovery.input').every(e=>e.m4===false),true);
  assert.deepEqual(log,['observe','observe']);
});
test('a changed foreground document prevents restarting a failed solo turn',async()=>{
  let text='first';
  const pc=await createComputer({root:'/lab',targets:{src:{path:'/lab/a.txt',app:'reader'}},
    invoke:async(_,req)=>({...req,ok:true,pid:2,window:'win',front:true,elements:[{id:'a',text}]})});
  await pc.dispatch({id:'initial',name:'observe',args:{target:'src'},model:'test',generation:0});
  const w=wire(),events=[];
  const done=runComputer({pc,signal:new AbortController().signal,brief:'Read source',wav:silentTestWave(),recover:true,
    targets:{src:'source'},transport:()=>w.ws,note(type){events.push(type)}});
  w.configure();
  text='human change';
  w.ws.emit('error',Error('invalid_function_call'));
  await assert.rejects(done,/Foreground changed/);
  assert.ok(events.includes('recovery.blocked'));
  assert.equal(events.filter(e=>e==='attempt.start').length,1);
});

test('opt-in advice crosses Pi as data only, voice remains active and the device is rechecked',async t=>{
  const {createPlanReview}=require('../FlagDive/solo/plan-review.cjs');
  const wait=Promise.withResolvers(),notes=[],operations=[],control=new AbortController();
  const note=(type,data)=>notes.push({type,...data});
  const planner=createPlanReview({model:'minimax-m4',brief:'Read source',targets:['src'],note,
    env:{FLAGDIVE_PLANNER_ORIGIN:'https://planner.invalid',FLAGDIVE_PLANNER_KEY:'offline'},
    request:()=>wait.promise});
  const pc=await createComputer({root:'/lab',targets:{src:{path:'/lab/a',app:'reader'}},planner,note,
    async invoke(root,r){
      operations.push(r.action);
      return {app:r.app,path:r.path,ok:true,pid:4,window:'7',front:true,text:'restricted',elements:[]};
    }});
  await pc.dispatch({id:'setup',name:'observe',args:{target:'src'},model:'test',generation:0});
  const w=wire();
  const done=runComputer({pc,planner,signal:control.signal,brief:'Read source',wav:silentTestWave(),recover:true,
    targets:{src:'source'},transport:()=>w.ws,note});
  t.after(()=>control.abort());
  w.configure();w.unit(0);w.unit(1);
  w.call('query','request_plan',{reason:'complex'});
  await new Promise(r=>setImmediate(r));
  assert.equal(planner.requests,1);
  w.unit(2);w.unit(3);
  assert.equal(notes.some(e=>e.type==='tool_result'&&e.id==='query'),false);
  const advice=[{goal:'Read source',target:'src',method:'inspect'}];
  wait.resolve(response({plan:advice}));
  await new Promise(r=>setImmediate(r));
  const result=notes.find(e=>e.type==='tool_result'&&e.id==='query').result;
  assert.deepEqual(result.advice,advice);
  assert.equal(result.executed,false);
  assert.deepEqual(operations,['observe','observe']);
  assert.ok(notes.some(e=>e.type==='pi.dispatch'&&e.name==='request_plan'));
  control.abort();
  await assert.rejects(done,/No verified/);
});

test('a device takeover stops a pending review even if the host has not signalled',async()=>{
  const {createPlanReview}=require('../FlagDive/solo/plan-review.cjs');
  const wait=Promise.withResolvers(),notes=[],controller=new AbortController();
  const note=(type,data)=>notes.push({type,...data});
  const planner=createPlanReview({model:'minimax-m4',brief:'Read source',targets:['src'],note,
    env:{FLAGDIVE_PLANNER_ORIGIN:'https://planner.invalid',FLAGDIVE_PLANNER_KEY:'offline'},
    request:()=>wait.promise});
  const pc=await createComputer({root:'/lab',targets:{src:{path:'/lab/a',app:'reader'}},planner,note,
    invoke:async()=>{throw Error('Unexpected device call')}});
  const w=wire();
  const done=runComputer({pc,planner,signal:controller.signal,brief:'Read source',wav:silentTestWave(),recover:true,
    targets:{src:'source'},transport:()=>w.ws,note});
  w.configure();w.unit(0);w.unit(1);
  w.call('plan','request_plan',{reason:'complex'});
  await new Promise(r=>setImmediate(r));
  assert.equal(planner.requests,1);
  pc.takeover();
  await assert.rejects(done,/No verified/);
  wait.resolve(response({plan:[{goal:'Read source',target:'src',method:'verify'}]}));
  await new Promise(r=>setImmediate(r));
  assert.equal(pc.generation,1);
  assert.ok(notes.some(e=>e.type==='planner.result'&&e.outcome==='cancelled'));
  assert.ok(!notes.some(e=>['planner.submitted','tool_result'].includes(e.type)));
});

test('action-only retirement starts at the applied write, never at an observation ACK',async t=>{
  const control=new AbortController(),w=wire(),events=[];
  let text='',writes=0,front=false;
  const note=(type,data)=>events.push({type,...data});
  const pc=await createComputer({root:'/lab',targets:{
    draft:{app:'editor',path:'/lab/a',initial:'',write:true}},note,
    async invoke(root,r){
      if(r.action==='type'){writes++;text=r.text}
      if(r.action==='focus')front=true;
      return {app:r.app,path:r.path,ok:true,pid:4,window:'7',front,text,
        elements:[{role:'AXTextArea',id:'raw',editable:true,text}]};
    }});
  const run=runComputer({pc,signal:control.signal,brief:'write test',wav:silentTestWave(),actionOnly:true,
    targets:{draft:'document'},transport:()=>w.ws,note});
  t.after(()=>control.abort());
  function ack(call_id,unit){
    const item={type:'function_call_output',call_id,status:'completed'};
    w.emit({type:'conversation.item.added',item});
    w.emit({type:'conversation.item.done',item,sglang:{unit_id:'unit_'+unit}});
  }
  w.ws.sent=new Map();
  w.configure(true);w.unit(0);w.unit(1);
  w.call('read','observe',{target:'draft'});
  await new Promise(r=>setImmediate(r));
  const preview=events.find(e=>e.type==='tool_result'&&e.id==='read').result;
  assert.equal(preview.front,false);
  assert.equal(preview.elements[0].id,undefined);
  assert.equal(preview.elements[0].editable,false);
  assert.match(preview.status,/focus/);
  ack('read',2);
  w.call('focus','focus',{target:'draft'});
  await new Promise(r=>setImmediate(r));
  ack('focus',3);
  w.call('empty','type',{target:'draft',id:'1',text:''});
  await new Promise(r=>setImmediate(r));
  assert.equal(writes,0);
  assert.equal(events.find(e=>e.type==='tool_result'&&e.id==='empty').result.executed,false);
  ack('empty',4);
  w.call('write','type',{target:'draft',id:'1',text:'test'});
  await new Promise(r=>setImmediate(r));
  assert.equal(writes,1);
  ack('write',5);
  const sent=w.packets.length;
  w.call('late','type',{target:'draft',id:'2',text:'late'});
  await new Promise(r=>setImmediate(r));
  assert.equal(w.packets.length,sent);
  assert.equal(writes,1);
  assert.equal(text,'test');
  assert.deepEqual(events.filter(e=>e.type==='tool.retired').map(e=>[e.id,e.write]),[['late','write']]);
  control.abort();
  await assert.rejects(run,/No verified/);
});
