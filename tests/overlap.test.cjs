'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {OverlapActions,overlapTools,Continuation}=require('../FlagDive/solo/overlap.cjs');
const {Realtime,model}=require('../FlagDive/solo/realtime.cjs');
const {createDesktopRuntime}=require('../FlagDive/plugins/desktop/index.cjs');

function setup(app='Preview'){
  const signal=new AbortController().signal;
  const actions=Object.assign(Object.create(OverlapActions.prototype),{
    check(){},note(){},current:async()=>({app}),allowed:['TextEdit',app],seenSource:true,
    canWrite:()=>false,save:assert.fail,focus:assert.fail,compute:assert.fail,
    latest:{app,captured:performance.now(),epoch:1},count:0,idle:[]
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
  assert.equal((await invoke('a','switch_app',{app:'预览'})).status,'already_visible');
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
  const owner={target:'TextEdit',epoch:3,signal:new AbortController().signal};
  const frame={app:'TextEdit',epoch:3,captured:100};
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

test('Preview then table request in one incremental response survives a busy executor',()=>{
  const c=new Continuation();
  const owner={id:'focus',response:'stream',target:'Preview',epoch:4,signal:new AbortController().signal};
  const queue=(ended,scope)=>c.defer('t','save_table',{row:'P7'},owner,ended,100,scope);
  assert.equal(queue(0,'stream'),false);
  assert.equal(queue(1,'other'),false);
  assert.equal(queue(1,'stream'),true);
  const preview={app:'Preview',epoch:4,captured:106};
  assert.equal(c.release(owner,preview,111).valid,false);
  owner.confirmed=true;
  assert.equal(queue(1,'stream'),true);
  assert.equal(c.release(owner,{...preview,epoch:6},111).valid,false);
  assert.equal(queue(1,'stream'),true);
  assert.equal(c.release(owner,preview,112).valid,true);
  assert.equal(c.release(owner,preview,113),undefined);
});

test('a calculator dependent is fenced by the result, owner and cancellation',()=>{
  const c=new Continuation(),owner=new AbortController();
  Object.assign(owner,{target:'Calculator',calculating:true,response:'r',id:'c'});
  const frame={app:'Calculator',captured:180};
  assert.equal(c.defer('b','calculator_keys',{},owner,1,100,'r'),false);
  assert.equal(c.defer('b','save_text',{},owner,0,100,'r'),false);
  assert.equal(c.defer('b','switch_app',{app:'TextEdit'},owner,0,100,'r'),true);
  assert.equal(c.release(owner,frame,200).valid,false);
  owner.confirmed=true;
  assert.equal(c.defer('b','save_text',{text:'24'},owner,1,100,'r'),true);
  owner.abort();
  assert.equal(c.release(owner,frame,200).valid,false);
});

test('a same-unit follow-up wins over a reminder, even after an applied denial',()=>{
  const c=new Continuation(),voice={units:4,calls:new Map([['a','applied']]),canRemind:true};
  const due=()=>c.due(voice,{ended:3*16000,source:true,fresh:true});
  c.result({ok:false,status:'row_conflict'},100);
  c.applied('unit_4');
  assert.equal(due(),undefined);
  voice.calls.set('new','waiting');
  voice.units++;
  assert.equal(due(),undefined);
  assert.equal(c.used.size,0);
});

test('a confirmed redundant focus allows just one fast follow-up even during speech output',()=>{
  const c=new Continuation(),voice={units:5,calls:new Map(),canRemind:true};
  const due=(fresh=true)=>c.due(voice,{ended:64000,source:true,fresh});
  assert.equal(due(),'rtc.resume');
  c.response({kind:'response.created',response_id:'speaking'});
  c.result({ok:true,status:'visible'},110,true);
  c.applied('unit_5');
  assert.equal(due(),undefined);
  voice.units++;
  assert.equal(due(false),undefined);
  assert.equal(due(),'rtc.remind');
  c.applied('unit_6');
  voice.units++;
  assert.equal(due(),undefined);
});

test('non-progress history detects consecutive and alternating no-ops without blocking a new target',()=>{
  const {sameActions}=require('../third_party/desktop-feedback/stream.cjs');
  assert.equal(sameActions(['a','b','a','b']),true);
  assert.equal(sameActions(['a','a','a']),true);
  assert.equal(sameActions(['a','b','a','c']),false);
  const {actions}=setup();
  actions.canWrite=()=>true;
  for(let i=0;i<3;i++)actions.unchanged('a');
  assert.ok(!actions.stalled);
  actions.unchanged('a');
  assert.equal(actions.stalled,'no_progress');
});

test('readback can catch up without replaying calculator keys and respects cancellation',async()=>{
  const {actions,run}=setup('Calculator');
  let keys=0,reads=0;
  actions.compute=async()=>{keys++;actions.computed=true};
  actions.current=async()=>({app:'Calculator',display:++reads<3?'0':'27',expression:reads<3?'':'9×3'});
  actions.note=()=>{};
  assert.equal((await run('calculator_keys',{keys:'C9*3='})).display,'27');
  assert.equal(keys,1);
  const {observeAfterInput}=require('../third_party/desktop-feedback/stream.cjs');
  const ctrl=new AbortController();
  await assert.rejects(observeAfterInput(ctrl.signal,()=>{ctrl.abort();return 1},Boolean),{name:'AbortError'});
});

test('verified evidence may release a previously stable return but never a withdrawn one',()=>{
  const {actions}=setup('Calculator');
  let returns=0;
  Object.assign(actions,{table:true,rowCheck:{observe(){}},prepareReturn(){returns++;return true}});
  const request='切换回文本编辑用数字';
  actions.hypothesis(request,100);
  actions.hypothesis(request,500);
  assert.equal(returns,0);
  actions.value='27';
  actions.hypothesis('不对，先不要切回文本编辑',550);
  actions.tryReturn();
  assert.equal(returns,0);
  actions.hypothesis(request,900);
  actions.hypothesis(request,1300);
  actions.tryReturn();
  assert.equal(returns,1);
});

test('redundant focus cannot erase an unresolved row conflict or reveal a changed selector',async()=>{
  const {actions,run}=setup();
  actions.conflict='A7';
  actions.rowCheck={stable:true,tag:'A7'};
  actions.extract=()=>({text:'not in the model receipt'});
  assert.deepEqual(await run('switch_app',{app:'预览'}),
    {ok:false,status:'row_conflict',requested_row:'A7',app:'Preview'});
  actions.rowCheck.tag='A8';
  assert.equal((await run('switch_app',{app:'预览'})).requested_row,undefined);
  actions.rowCheck.tag='A7';
  actions.extract=()=>undefined;
  assert.equal((await run('switch_app',{app:'预览'})).requested_row,undefined);
});

test('no-op detection is local and keeps a known visible receipt on the wire',()=>{
  let local,remote;
  const v=new Realtime({scope:'overlap',hz:10,omni:true,transport:()=>{},tools:overlapTools(),
    emit:(kind,data)=>{if(kind==='tool_result')local=data}});
  v.state='ready';
  v.ws={readyState:1,bufferedAmount:0,send:s=>{remote=JSON.parse(JSON.parse(s).item.output)}};
  v.calls.set('x','waiting');
  v.respond('x',{ok:true,status:'already_visible',app:'Calculator'});
  assert.equal(local.unchanged,true);
  assert.deepEqual(remote,{ok:true,status:'visible',app:'Calculator',task_status:'pending'});
  v.calls.set('late','waiting');
  v.respond('late',{ok:false,status:'already_saved'});
  assert.deepEqual(remote,{ok:false,status:'already_saved',executed:false,task_status:'saved'});
});

test('same-target focus can join a local activation without switching the target',()=>{
  const c=new Continuation(),o=new AbortController();
  o.target='Preview';
  assert.equal(c.defer('a','switch_app',{app:'TextEdit'},o,0,100,'r'),false);
  assert.equal(c.defer('a','switch_app',{app:'预览'},o,0,101,'r'),true);
  const f={app:'Preview',epoch:3,captured:600};
  c.observe(o,f);
  c.confirm(o,{app:'Preview',ok:true});
  assert.equal(c.release(o,f,620).valid,true);
});

test('end cue may join the last PCM unit only after the last packet and previous receipt unit',()=>{
  const c=new Continuation(),v={samples:23680,units:1,canRemind:true,calls:new Map()};
  const due=()=>c.due(v,{ended:24000,source:true,fresh:true});
  assert.equal(due(),undefined);
  v.samples=24000;
  assert.equal(due(),undefined);
  c.applied('unit_0');
  assert.equal(due(),'rtc.resume');
  assert.equal(due(),undefined);
  const blocked=new Continuation();
  blocked.applied('unit_1');
  assert.equal(blocked.due(v,{ended:24000,source:true,fresh:true}),undefined);
  v.units=2;
  v.samples=36000;
  assert.equal(blocked.due(v,{ended:24000,source:true,fresh:true}),'rtc.resume');
});

test('first target frame binds a real switch and pending work expires on switch-away or new reply',()=>{
  for(const variant of ['same','other','new','cancelled','completed','never_seen']){
    const c=new Continuation(),o=new AbortController();
    Object.assign(o,{id:'a',target:'Preview',response:'r'});
    assert.ok(c.defer('b','save_table',{row:'A7'},o,1,101,'r'));
    const f={app:'Preview',epoch:8,captured:130};
    c.observe(o,{app:'TextEdit',epoch:7});
    if(variant!=='never_seen')c.observe(o,f);
    if(variant==='other')c.observe(o,{app:'TextEdit',epoch:9});
    if(variant==='new')c.response({kind:'response.created',response_id:'r2'});
    if(['cancelled','completed'].includes(variant))
      c.response({kind:'response.done',response_id:'r',status:variant});
    c.confirm(o,{ok:false,status:'row_conflict',app:'Preview',requested_row:'A7'});
    assert.equal(c.release(o,f,144).valid,['same','completed'].includes(variant),variant);
  }
});

test('overlap describes only the available feedback fields without leaking fixture values',()=>{
  const {configureOmni}=require('../FlagDive/solo/omni.cjs');
  for(const table of [false,true]){
    const s={tools:overlapTools({table,allowed:['Preview','TextEdit']}),sglang:{}};
    configureOmni(s,true);
    assert.equal(s.instructions.includes('requested_row'),table);
    assert.equal(s.instructions.includes('display'),!table);
    assert.doesNotMatch(s.instructions,/RF391|青山|2268|A2|B2|C3/);
  }
});

test('a guessed answer cannot replace calculator use, even when numerically correct',async()=>{
  const {actions,run}=setup('Calculator');
  actions.canWrite=()=>true;
  assert.equal((await run('save_text',{text:'27'})).status,'calculator_not_used');
  actions.computed=true;
  actions.value='27';
  assert.equal((await run('save_text',{text:'28'})).status,'check_display');
  actions.save=async text=>({ok:text==='27'});
  assert.equal((await run('save_text',{text:'27'})).status,'saved');
});

test('split clear must be observed and cannot write or authorize a different calculator',async()=>{
  const {actions,run}=setup('Calculator');
  let display='7',expression='',clears=0;
  actions.current=async()=>({app:'Calculator',display,expression});
  actions.clearCalculator=async()=>{clears++;display='0'};
  actions.waitFrame=async()=>{};
  actions.canWrite=()=>true;
  const keys=keys=>run('calculator_keys',{keys});
  assert.equal((await keys('9*3=')).ok,false);
  assert.equal((await keys('C')).status,'cleared');
  assert.equal((await run('save_text',{text:'0'})).ok,false);
  assert.equal((await keys('AC')).status,'cleared');
  assert.equal(clears,1);
  assert.equal((await keys('9*')).ok,false);
  display='1';
  assert.equal((await keys('9*3=')).status,'stale_view');
  display='0';
  actions.latest.epoch++;
  assert.equal((await keys('9*3=')).status,'stale_view');
});

test('split calculator expression enters keys exactly once and reads the actual display',async()=>{
  for(const formula of ['9*3=','C9*3=']){
    const {actions,run}=setup('Calculator');
    let display='7',expression='',clears=0;
    const pressed=[];
    actions.current=async()=>({app:'Calculator',display,expression});
    actions.clearCalculator=async()=>{clears++;display='0'};
    actions.sendKey=async(app,k)=>{pressed.push(k);if(k==='return'){display='27';expression='9×3'}};
    actions.waitFrame=async()=>{actions.latest.captured=performance.now()};
    delete actions.compute;
    const keys=keys=>run('calculator_keys',{keys});
    assert.equal((await keys('C')).status,'cleared');
    assert.equal((await keys(formula)).display,'27');
    assert.equal((await keys(formula)).ok,false);
    assert.equal(clears,1);
    assert.deepEqual(pressed,['9','shift+8','3','return']);
  }
});

test('only a verified clear may release one waiting calculator call in the same response',()=>{
  const c=new Continuation(),owner=new AbortController();
  Object.assign(owner,{id:'c',response:'r',target:'Calculator',epoch:3,clearing:true,calculating:true});
  assert.equal(c.defer('s','save_text',{},owner,1,10,'r'),false);
  assert.equal(c.defer('a','calculator_keys',{keys:'5+6='},owner,0,10,'r'),true);
  c.confirm(owner,{ok:true,status:'cleared',app:'Calculator'});
  assert.equal(c.release(owner,{app:'Calculator',epoch:3,captured:120},150).valid,true);
});

test('long narration can trigger one reminder after three units, never during an open receipt',()=>{
  const c=new Continuation(),voice={units:4,calls:new Map(),canRemind:true};
  const due=()=>c.due(voice,{ended:64000,source:true,fresh:true});
  assert.equal(due(),'rtc.resume');
  c.response({kind:'response.created',response_id:'live'});
  c.narrator='live';
  voice.units=6;
  assert.equal(due(),undefined);
  voice.calls.set('x','sent');
  voice.units=7;
  assert.equal(due(),undefined);
  voice.calls.set('x','applied');
  c.applied('unit_7');
  voice.units=8;
  assert.equal(due(),undefined);
  voice.units=11;
  assert.equal(due(),'rtc.remind');
  assert.equal(due(),undefined);
});

test('action-only sessions require a matching server grant and leave conversational sessions alone',t=>{
  const opts={omni:true,scope:'overlap',hz:10,tools:overlapTools(),transport(){},emit(){},onClose(){}};
  assert.throws(()=>new Realtime({...opts,scope:'desktop',omni:false,quiet:true}),/bounded/);
  for(const quiet of [false,true]){
    const v=new Realtime({...opts,quiet});
    t.after(()=>v.close());
    v.state='connecting';v.start=performance.now();
    let requested;
    v.ws={readyState:1,bufferedAmount:0,send:x=>requested=JSON.parse(x).session,terminate(){}};
    v.event({type:'session.created',session:{model}});
    const cfg=requested.sglang;
    assert.equal(cfg.stack_frames,10);
    assert.deepEqual(cfg.sampling,quiet?{force_listen_count:96}:undefined);
    assert.equal(cfg.finish_mode,quiet?'input_end':undefined);
    const granted={native_full_duplex:true,native_unit_ms:1000,tool_result_receipts:true,
      input_image_format:{types:['image/jpeg'],max_stack_frames:60,max_frames_per_unit:10}};
    const reply=()=>v.event({type:'session.updated',session:{model,tools:v.tools,
      audio:{input:{format:{rate:16000}},output:{format:{rate:24000}}},sglang:{...cfg,granted}}});
    if(quiet){
      assert.throws(reply,/action-only/);
      granted.sampling_parameters=['force_listen_count'];
      cfg.sampling.force_listen_count=3;
      assert.throws(reply,/action-only/);
      cfg.sampling.force_listen_count=96;
    }
    reply();
    assert.equal(v.state,'ready');
  }
});

test('a verified write retires late proposals without creating work or counterfeit receipts',t=>{
  const out=[],events=[];
  const voice=new Realtime({scope:'overlap',hz:10,omni:true,transport(){},tools:overlapTools(),
    emit:(event,x)=>events.push({event,...x}),onCall:assert.fail,onClose(){}});
  t.after(()=>voice.close());
  voice.state='ready';voice.receipts=true;
  voice.ws={readyState:1,bufferedAmount:0,send:x=>out.push(JSON.parse(x)),terminate(){}};
  const task={phase:'awaiting_receipt',verified:true,saveCommand:true,writeId:'final'};
  voice.calls.set('final','waiting');
  assert.throws(()=>voice.sealDocument(task),/unverified/);
  voice.respond('final',{ok:true,status:'saved'});
  for(const flags of [{phase:'failed'},{verified:false},{saveCommand:false},{writeId:'other'}])
    assert.throws(()=>voice.sealDocument({...task,...flags}),/unverified/);
  voice.sealDocument(task);
  const late=id=>voice.event({type:'response.function_call_arguments.done',name:'save_text',call_id:id,arguments:'{}'});
  late('late1');
  assert.throws(()=>late('late1'),/invalid late/);
  assert.throws(()=>late('final'),/invalid late/);
  assert.equal(new Continuation().drained(voice,false,1000),false);
  for(const kind of ['added','done'])voice.event({type:'conversation.item.'+kind,
    item:{type:'function_call_output',call_id:'final',status:kind==='done'?'completed':'in_progress'},
    sglang:{unit_id:'unit_19'}});
  late('late2');
  assert.equal(new Continuation().drained(voice,true,1000),true);
  voice.end();
  late('late3');
  assert.deepEqual(out.map(x=>x.type),['conversation.item.create','sglang.input_audio.end']);
  assert.deepEqual([...voice.calls],[['final','applied']]);
  assert.deepEqual(events.filter(x=>x.event==='tool.retired').map(x=>x.id),['late1','late2','late3']);
  assert.equal(events.filter(x=>x.event==='tool.applied').length,1);
});

test('an open FC-only response cannot suppress the final reminder after an acknowledged refusal',()=>{
  const c=new Continuation(),v={quiet:true,units:16,canRemind:true,calls:new Map()};
  const due=(opts={})=>c.due(v,{ended:16000*16,source:true,fresh:true,...opts});
  assert.equal(due(),'rtc.resume');
  c.response({kind:'response.created',response_id:'fc'});
  c.proposalResponse='fc';
  c.result({ok:false},0);
  c.applied('unit_17');v.units=18;
  assert.equal(due(),'rtc.retry');
  v.calls.set('blocked','sent');
  v.units=22;
  assert.equal(due(),undefined);
  v.calls.set('blocked','applied');
  c.applied('unit_22');
  v.units=25;
  assert.equal(due(),undefined);
  v.units++;
  for(const opts of [{fresh:false},{terminal:true},{busy:true}])assert.equal(due(opts),undefined);
  v.quiet=false;
  assert.equal(due(),undefined);
  v.quiet=true;
  c.response({kind:'response.created',response_id:'other'});
  assert.equal(due(),undefined);
  c.proposalResponse='other';
  c.applied('unit_26');
  v.units=30;
  assert.equal(due(),'rtc.remind');
  v.units+=4;
  assert.equal(due(),undefined);
});

test('an early return and its dependent save both explain the missing calculator step',async()=>{
  const {run}=setup('Calculator');
  const denied=await run('switch_app',{app:'TextEdit'});
  assert.equal(denied.status,'calculator_not_used');
  const c=new Continuation(),owner=new AbortController();
  Object.assign(owner,{id:'focus',target:'TextEdit',response:'reply'});
  const queue=()=>c.defer('write','save_text',{text:'27'},owner,1,100,'reply');
  assert.ok(queue());
  c.confirm(owner,denied);
  const held=c.release(owner,{app:'Calculator',epoch:3,captured:110},120);
  assert.equal(held.valid,false);
  assert.equal(held.reason,'calculator_not_used');
  assert.ok(queue());
  owner.abort();
  assert.equal(c.release(owner,null,160).reason,'stale_view');
});
