'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {OverlapActions,overlapTools,Continuation}=require('../FlagDive/solo/overlap.cjs');
const {Realtime,model}=require('../FlagDive/solo/realtime.cjs');
const {createDesktopRuntime}=require('../FlagDive/plugins/desktop/index.cjs');

function setup(app='Preview'){
  const signal=new AbortController().signal;
  const actions=Object.assign(Object.create(OverlapActions.prototype),{
    check(){},current:async()=>({app}),allowed:['TextEdit',app],seenSource:true,
    canWrite:()=>false,save:assert.fail,focus:assert.fail,compute:assert.fail,
    latest:{app,captured:performance.now(),epoch:1},count:0
  });
  return {actions,run:(name,args)=>actions.call(name,args,signal)};
}
test('separate negotiated profile, single-second units, active speech does not authorize edits',async()=>{
  const opt={scope:'overlap',omni:true,hz:10,transport:()=>{},tools:overlapTools()};
  for(const other of [{unitMs:200},{omni:false},{hz:5},{tools:[{name:'delegate_task'}]}])
    assert.throws(()=>new Realtime({...opt,...other}));
  const {actions}=setup();
  const runtime=await createDesktopRuntime({actions,overlap:true});
  const invoke=(id,name,args)=>runtime.dispatch({id,name,args,signal:new AbortController().signal,model});
  assert.deepEqual(runtime.declarations,opt.tools);
  assert.equal((await invoke('a','switch_app',{app:'预览'})).status,'visible');
  assert.equal((await invoke('b','save_text',{text:'early'})).status,'listening');
  assert.equal((await invoke('c','switch_app',{app:'Safari'})).status,'scope');
  actions.latest.captured-=550;
  assert.equal((await invoke('d','switch_app',{app:'预览'})).status,'stale_view');
});
test('a changed view during dispatch blocks even a whitelisted command',async()=>{
  const {actions,run}=setup();
  actions.current=async()=>{actions.latest={...actions.latest,epoch:2};return {app:'Preview'}};
  assert.equal((await run('switch_app',{app:'文本编辑'})).status,'stale_view');
});
test('the continuation waits for speech, readback and consumption and never replays a command',()=>{
  const c=new Continuation(),voice={canRemind:true,units:1,calls:new Map([['a','sent']])};
  const due=(opts={})=>c.due(voice,{ended:19200,fresh:true,source:true,...opts});
  assert.equal(due(),undefined);
  voice.units=2;
  assert.equal(due(),undefined);
  voice.calls.set('a','applied');
  for(const block of [{busy:true},{fresh:false},{terminal:true}])assert.equal(due(block),undefined);
  assert.equal(due({ended:0,source:false}),undefined);
  assert.equal(due({ended:0}),'rtc.stage');
  assert.equal(due({ended:0}),undefined);
  assert.equal(due(),'rtc.resume');
  assert.equal(due(),undefined);
  c.denied=true;
  assert.equal(due(),'rtc.retry');
  assert.equal(due(),undefined);
});
test('return requires a direct instruction and extraction agrees across both frames',()=>{
  const {actions}=setup();
  assert.equal(actions.shouldReturn('如果切回文本编辑'),false);
  assert.equal(actions.shouldReturn('先别切回文本编辑'),false);
  assert.equal(actions.shouldReturn('然后切回文本编辑用编号'),true);
  const cells=[{x:.1,y:.1,text:'行'},{x:.4,y:.1,text:'姓名'},
    {x:.1,y:.2,text:'P4'},{x:.4,y:.2,text:'林',confidence:.95}];
  const {RowCheck}=require('../FlagDive/solo/guarded.cjs');
  actions.rowCheck=new RowCheck();
  actions.observations=[{cells},{cells:structuredClone(cells)}];
  actions.spoken='读取P4姓名';
  actions.rowCheck.observe(actions.spoken,100);
  assert.equal(actions.extract('spoken'),undefined);
  actions.rowCheck.observe(actions.spoken,700);
  assert.equal(actions.extract('P4').text,'林');
  assert.equal(actions.extract('P5'),undefined);
  actions.observations[1].cells[3].text='杨';
  assert.equal(actions.extract('P4'),undefined);
});
test('one dependent waits only for the very same confirmed focus request',()=>{
  const c=new Continuation();
  const owner={target:'TextEdit',signal:new AbortController().signal};
  const frame={app:'TextEdit',captured:100};
  const offer=()=>c.defer('b','save_text',{text:'x'},owner,1,50);
  assert.equal(c.defer('a','save_text',{},owner,0,50),false);
  assert.equal(offer(),true);
  assert.equal(offer(),false);
  assert.equal(c.release(owner,frame,105).valid,false);
  owner.confirmed=true;
  for(const [o,f,now,ok] of [[{...owner},frame,105,false],[owner,frame,1600,false],
      [owner,{...frame,app:'Preview'},105,false],[owner,frame,550,false],[owner,frame,120,true]]){
    assert.ok(offer());
    assert.equal(c.release(o,f,now).valid,ok);
    assert.equal(c.release(o,f,now),undefined);
  }
});
test('a response in progress cannot consume the last reminder budget',()=>{
  const c=new Continuation(),voice={units:2,canRemind:true,calls:new Map()};
  const due=()=>c.due(voice,{ended:24000,source:true,fresh:true});
  assert.equal(due(),'rtc.resume');
  c.response({kind:'response.created',response_id:'new'});
  voice.units+=4;
  c.response({kind:'response.done',response_id:'old'});
  assert.equal(due(),undefined);
  c.response({kind:'response.done',response_id:'new'});
  assert.equal(due(),'rtc.remind');
  voice.units+=3;
  assert.equal(due(),undefined);
});

test('cross-window receipt memory is limited to a successful numeric display',()=>{
  const voice=new Realtime({scope:'overlap',hz:10,omni:true,transport:()=>{},tools:overlapTools(),emit(){}});
  voice.state='ready';
  const results=[];
  voice.ws={readyState:1,bufferedAmount:0,send:s=>results.push(JSON.parse(JSON.parse(s).item.output))};
  for(const [ok,display] of [[true,'-32.51'],[false,'87'],[true,'invalid'],[true,'3\n4']]){
    const id=String(results.length);
    voice.calls.set(id,'waiting');
    voice.respond(id,{ok,display,status:'visible',privateText:'editor'});
  }
  assert.deepEqual(results.map(r=>r.display),['-32.51',undefined,undefined,undefined]);
  assert.ok(results.every(r=>!Object.hasOwn(r,'privateText')));
});
test('table transfer exposes a row selector only, never arbitrary editor content',()=>{
  const tools=overlapTools({table:true,allowed:['Preview','TextEdit']});
  assert.deepEqual(tools.map(t=>t.name),['save_table','switch_app']);
  assert.deepEqual(tools[0].parameters.required,['row']);
  assert.equal(tools[0].parameters.properties.text,undefined);
  const {actions}=setup();
  assert.equal(actions.extract('ABC239'),undefined);
  assert.equal(actions.extract(undefined),undefined);
});
test('conflicting selectors never edit and repeating them across switches stops dispatch',async()=>{
  const {actions,run}=setup();
  const cells=[{x:.1,y:.1,text:'行'},{x:.4,y:.1,text:'标签'},
    {x:.1,y:.2,text:'P4'},{x:.4,y:.2,text:'林',confidence:.95}];
  const {RowCheck}=require('../FlagDive/solo/guarded.cjs');
  Object.assign(actions,{table:true,canWrite:()=>true,rowCheck:new RowCheck(),note(){},
    spoken:'请读P4标签',observations:[{id:3,cells},{id:7,cells:structuredClone(cells)}]});
  actions.rowCheck.observe(actions.spoken,100);
  actions.rowCheck.observe(actions.spoken,800);
  for(let i=0;i<3;i++){
    await run('switch_app',{app:'预览'});
    const r=await run('save_table',{row:'P3'});
    assert.deepEqual(r,{ok:false,status:'row_conflict',requested_row:'P4'});
  }
  assert.equal(actions.stalled,'repeated_selector');
  assert.equal((await run('save_table',{row:'P4'})).status,'closed');
});
test('a denied response can carry a constrained selector, never the transcript or cell value',()=>{
  const voice=new Realtime({scope:'overlap',hz:10,omni:true,transport:()=>{},tools:overlapTools(),emit(){}});
  voice.state='ready';
  const results=[];
  voice.ws={readyState:1,bufferedAmount:0,send:s=>results.push(JSON.parse(JSON.parse(s).item.output))};
  for(const [status,requested_row] of [['row_conflict','P4'],['row_conflict','P4 extra'],['closed','P4']]){
    const id=String(results.length);
    voice.calls.set(id,'waiting');
    voice.respond(id,{ok:false,status,requested_row,text:'discard'});
  }
  assert.deepEqual(results.map(r=>r.requested_row),['P4',undefined,undefined]);
  assert.ok(results.every(r=>!Object.hasOwn(r,'text')));
});
test('verified save does not retire a rejected follow-up before it is consumed',()=>{
  const c=new Continuation(),voice={calls:new Map([['save','applied'],['late','received']])};
  assert.equal(c.drained(voice,true,2900),false);
  assert.throws(()=>c.drained(voice,true,8100),/unconsumed/);
  voice.calls.set('late','applied');
  assert.equal(c.drained(voice,false,4100),false);
  assert.equal(c.drained(voice,true,4100),true);
});
