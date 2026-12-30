'use strict';
// Real Pi validation and protocol handlers, memory-only driver and socket.
const test=require('node:test');
const assert=require('node:assert/strict');
const {createDesktopRuntime}=require('../FlagDive/plugins/desktop/index.cjs');
const {definitions}=require('../FlagDive/solo/tools.cjs');
const {quickTools,QuickActions}=require('../FlagDive/solo/early.cjs');
const {guardedTools}=require('../FlagDive/solo/guarded.cjs');
const {tableTools}=require('../FlagDive/solo/table.cjs');
const {DocumentTask}=require('../FlagDive/solo/task.cjs');
const {Realtime,model}=require('../FlagDive/solo/realtime.cjs');
const {WebSocket}=require('../FlagDive/duplex.cjs');

function request(overrides={}){
  return {id:'one',name:'switch_app',args:{app:'预览'},signal:new AbortController().signal,model,...overrides};
}

test('the desktop plugin advertises only the existing selected profile',async()=>{
  for(const [profile,tools] of [
    [{},definitions(false)],[{remember:true},definitions(true)],[{quick:true},quickTools()],
    [{quick:true,guarded:true},guardedTools()],[{quick:true,guarded:true,table:true},tableTools()]
  ]){
    const runtime=await createDesktopRuntime({...profile,actions:{call:assert.fail}});
    assert.deepEqual(runtime.declarations,tools);
    for(const name of ['delegate_task','edit_keynote','write_and_export_pptx'])
      await assert.rejects(runtime.dispatch(request({name})),/disabled/);
  }
});

test('Pi blocks missing and coerced values before the desktop driver',async()=>{
  const events=[],calls=[];
  const runtime=await createDesktopRuntime({remember:true,note:(type,data)=>events.push({type,...data}),
    actions:{call:(...args)=>{calls.push(args);return {ok:true}}}});
  await assert.rejects(runtime.dispatch(request()),/validation/);
  await assert.rejects(runtime.dispatch(request({id:'two',args:{app:'预览',objective:123}})),/permission/);
  assert.deepEqual(calls,[]);
  assert.deepEqual(events.filter(e=>e.type==='pi.before').map(e=>e.permitted),[false]);
  const input=request({id:'three',args:{app:'预览',objective:'检查'},execute:assert.fail});
  assert.deepEqual(await runtime.dispatch(input),{ok:true});
  assert.deepEqual(calls,[[input.name,input.args,input.signal]]);
  assert.deepEqual(events.filter(e=>e.id==='three').map(e=>e.type),
    ['pi.dispatch','pi.before','pi.after','pi.outcome']);
  assert(events.filter(e=>e.type==='pi.dispatch').every(e=>e.plugin==='desktop'));
});

test('the driver can still deny an unapproved app or a premature write',async()=>{
  const actions={call:QuickActions.prototype.call,check(){},count:0,allowed:['Preview','TextEdit'],
    canWrite:()=>false,focus:assert.fail,save:assert.fail};
  const runtime=await createDesktopRuntime({quick:true,actions});
  for(const call of [request({args:{app:'计算器'}}),request({id:'two',name:'save_text',args:{text:'X'}})]){
    const result=await runtime.dispatch(call);
    assert.equal(result.ok,false);
    assert(result.message);
  }
  assert.equal(actions.count,2);
});

test('no duplicate dispatch and no success from an aborted desktop operation',async()=>{
  const started=Promise.withResolvers(),reply=Promise.withResolvers(),controller=new AbortController();
  let calls=0;
  const runtime=await createDesktopRuntime({actions:{call(name,args,signal){
    calls++;
    started.resolve(signal);
    return reply.promise;
  }}});
  const run=runtime.dispatch(request({signal:controller.signal}));
  assert.equal(await started.promise,controller.signal);
  await assert.rejects(runtime.dispatch(request({id:'two'})),/in progress/);
  controller.abort(Error('takeover'));
  reply.resolve({ok:true});
  await assert.rejects(run,/takeover/);
  await assert.rejects(runtime.dispatch(request({id:'three',signal:controller.signal})),/takeover/);
  assert.equal(calls,1);
});

test('Pi completion still needs one realtime reply and its matching task receipt',async t=>{
  const task=new DocumentTask(),events=[],sent=[];
  const note=(event,data={})=>{
    events.push(event);
    task.observe({event,ms:events.length,...data});
  };
  const actions={call(name,args){
    assert.equal(name,'save_table');
    assert.deepEqual(args,{row:'X7'});
    note('typed');
    note('key',{keys:'cmd+s'});
    note('save_verified');
    return {ok:true};
  }};
  const runtime=await createDesktopRuntime({table:true,guarded:true,quick:true,actions,note});
  let work;
  const voice=new Realtime({tools:runtime.declarations,emit:note,onClose(){},onCall(id,name,args){
    assert(task.begin(id,name,events.length));
    work=runtime.dispatch(request({id,name,args})).then(result=>voice.respond(id,result));
  }});
  voice.state='ready';
  voice.ws={readyState:WebSocket.OPEN,bufferedAmount:0,send:data=>sent.push(JSON.parse(data)),terminate(){}};
  t.after(()=>voice.close());
  note('voice_fed');
  voice.event({type:'response.function_call_arguments.done',call_id:'save',name:'save_table',
    arguments:JSON.stringify({row:'X7'})});
  assert.equal(await work,true);
  assert.equal(voice.respond('save',{ok:true}),false);
  assert.equal(sent.length,1);
  assert.equal(sent[0].item.call_id,'save');
  assert.equal(task.phase,'awaiting_receipt');
  voice.event({type:'conversation.item.done',item:{type:'function_call_output',call_id:'save',status:'completed'}});
  assert.equal(task.phase,'complete');
  assert.deepEqual(events,['voice_fed','tool_call','pi.dispatch','pi.before','typed','key','save_verified',
    'pi.after','pi.outcome','tool_result','tool.applied']);
});
