'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {session,command,decide,declarations}=require('../benchmarks/verified.cjs');
const {model}=require('../FlagDive/solo/realtime.cjs');

test('Screenshot inputs use native display extents and the restricted keyboard',()=>{
  assert.deepEqual(command('click',{point:'[1000, 1000]'}),{action:'CLICK',x:1919,y:1079});
  assert.deepEqual(command('move',{point:'500,500'}),{action:'MOVE_TO',x:960,y:540});
  assert.deepEqual(command('key',{key:'Ctrl+s'}),{action:'HOTKEY',keys:['ctrl','s']});
  assert.deepEqual(command('scroll',{dy:'-2'}),{action:'SCROLL',dy:-2});
  for(const [name,args] of [['type',{text:'a\n'}],['key',{key:'alt+f2'}],
    ['key',{key:'ctrl+alt+t'}],['exec',{}],['scroll',{dy:'0'}],['move',{point:'1001,0'}]])
    assert.throws(()=>command(name,args));
});

test('one screenshot gets one candidate, no speech actions, and a sealed receipt unit',async()=>{
  const sock=new EventEmitter(),wire=[];
  Object.assign(sock,{readyState:1,bufferedAmount:0,terminate(){},
    send:raw=>wire.push(JSON.parse(raw)),close:()=>sock.emit('close')});
  const event=(type,data={})=>sock.emit('message',JSON.stringify({type,...data}),false);
  const call=id=>event('response.function_call_arguments.done',{name:'wait',call_id:id,arguments:'{}'});
  const frame=index=>{
    event('sglang.input_image.accepted');
    for(let i=index*50;i<index*50+50;i++)event('sglang.input_audio.accepted',{seq:i,accepted_end_ms:20*(i+1)});
    event('sglang.unit.done',{unit_id:'unit_'+index,sglang:{media_time:{t_start_ms:index*1000,duration_ms:1000}}});
  };
  const notes=[];
  const client=session('Observe.',ev=>notes.push(ev),new AbortController(),()=>sock);
  const connection=client.connect();
  event('session.created',{session:{model}});
  const cfg=wire[0].session;
  assert.equal(cfg.sglang.stack_frames,1);
  const granted={input_image_format:{max_bytes:524288,types:['image/jpeg'],max_frames_per_unit:1,max_stack_frames:1},
    native_full_duplex:true,native_unit_ms:1000,tool_result_receipts:true,supports_text_injection:true,
    sampling_parameters:['force_listen_count']};
  event('session.updated',{session:{...cfg,model,sglang:{...cfg.sglang,granted},
    audio:{input:{format:{rate:16000}},output:{format:{rate:24000}}}}});
  await connection;
  const prediction=client.snapshot('/9j/AA==');
  event('response.output_audio_transcript.delta',{delta:'wait()'});
  call('a');
  call('b');
  frame(0);
  assert.deepEqual(await prediction,{id:'a',name:'wait',args:{}});
  client.reply('a',{posted:true});
  const finished=client.finish('/9j/AA==');
  for(const id of ['b','a']){
    const item={type:'function_call_output',call_id:id,status:'completed'};
    event('conversation.item.added',{item});
    event('conversation.item.done',{item,sglang:{unit_id:'unit_1'}});
  }
  call('c');
  frame(1);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(wire.at(-1).type,'sglang.input_audio.end');
  event('sglang.input_audio.drained',{consumed_ms:2000,accepted_end_ms:2000});
  event('session.closed');
  assert.equal((await finished).errors,0);
  assert.equal(wire.filter(e=>e.item?.role==='user').length,1);
  assert.equal(wire.filter(e=>e.item?.type==='function_call_output').length,2);
  assert.equal(notes.filter(s=>s==='tool.retired').length,1);
  assert.equal(new Set(wire.map(e=>e.event_id)).size,wire.length);
});

test('Pi does not replay uncertain inputs or send a dummy FAIL when idle',async()=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>declarations}]});
  const inputs=[],replies=[];
  const queue=[null,{id:'1',name:'click',args:{point:'invalid'}},{id:'2',name:'wait',args:{}}];
  const options={runtime,observation:{jpeg:'jpeg',step:0},signal:new AbortController().signal,note(){},
    actor:{snapshot:()=>queue.shift(),reply:(id,r)=>replies.push([id,r.posted])},
    step:input=>{inputs.push(input);throw Error('uncertain')}};
  await assert.rejects(decide(options),/uncertain/);
  assert.deepEqual(replies,[['1',false]]);
  assert.equal(await decide(options),null);
  assert.deepEqual(inputs,[{action:'WAIT'}]);
});

test('no-effect budget survives waits and expires on a visible transition',async()=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const {InputGuard}=require('../benchmarks/actions.cjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>declarations}]});
  const actions=[],replies=[],guard=new InputGuard();
  const counter={value:0};
  let name='click',jpeg='same';
  const actor={
    snapshot:()=>({id:String(counter.value++),name,args:name==='click'?{point:'10,15'}:{}}),
    reply:(_,r)=>replies.push(r.status)};
  let observation={step:0,jpeg};
  const run=()=>decide({actor,runtime,observation,signal:new AbortController().signal,note(){},guard,step:input=>{
    actions.push(input.action);
    return {step:observation.step+1,type:'observation',jpeg};
  }});
  observation=await run();
  name='wait';
  observation=await run();
  name='click';
  observation=await run();
  assert.equal(await run(),null);
  assert.deepEqual(actions,['CLICK','WAIT','CLICK']);
  assert.deepEqual(replies.slice(-3),Array(3).fill('repeated_without_change'));
  name='wait';jpeg='new';
  observation=await run();
  assert.equal(replies.at(-1),'screen_changed');
  name='click';
  assert.equal((await run()).step,5);
  assert.equal(replies.at(-1),'screen_unchanged');
});

test('slot wording and higher slicing are isolated and require an explicit grant',()=>{
  const {Realtime}=require('../FlagDive/solo/realtime.cjs');
  const options={scope:'verified',taskPrompt:'A user objective.',quiet:true,omni:true,hz:1,
    screenshotPolicy:'slots',screenshotSlices:4,transport(){},tools:declarations,emit(){},onClose(){}};
  assert.throws(()=>new Realtime({...options,screenshotSlices:3}),/invalid screenshot slices/);
  assert.throws(()=>new Realtime({...options,scope:'arena',hz:10}),/invalid screenshot policy/);
  let cfg;
  const s=new Realtime(options);
  s.ws={readyState:1,bufferedAmount:0,send:line=>{cfg=JSON.parse(line).session},terminate(){}};
  s.state='connecting';
  s.event({type:'session.created',session:{model}});
  assert.match(cfg.instructions,/no_action/);
  assert.ok(!cfg.instructions.includes('A user objective.'));
  assert.equal(cfg.sglang.max_slice_nums,4);
  const granted={input_image_format:{max_bytes:524288,types:['image/jpeg'],max_frames_per_unit:1,max_stack_frames:1,max_slice_nums:9},
    native_full_duplex:true,native_unit_ms:1000,tool_result_receipts:true,supports_text_injection:true,
    sampling_parameters:['force_listen_count']};
  assert.throws(()=>s.event({type:'session.updated',session:{...cfg,model,sglang:{...cfg.sglang,max_slice_nums:1,granted},
    audio:{input:{format:{rate:16000}},output:{format:{rate:24000}}}}}),/unconfirmed screenshot slices/);
});

test('a changed screen and near-duplicate clicks do not unlock identical writes',()=>{
  const {WriteFence}=require('../benchmarks/verified.cjs');
  const fence=new WriteFence();
  const click={action:'CLICK',x:410,y:610};
  const input={action:'TYPING',text:'A sample value'};
  fence.record(click,true);
  fence.check(input);
  fence.record(input,true);
  fence.record({action:'WAIT'},true);
  fence.record({...click,y:616},true);
  assert.throws(()=>fence.check(input),/duplicate_input_check_focus/);
  fence.record({...click,y:900},false);
  assert.throws(()=>fence.check(input),/duplicate_input_check_focus/);
  fence.record({...click,y:900},true);
  fence.check(input);
  fence.record(input,false);
  fence.record({action:'PRESS',key:'tab'},false);
  assert.throws(()=>fence.check(input),/duplicate_input_check_focus/);
  fence.record({action:'PRESS',key:'tab'},true);
  fence.check(input);
  new WriteFence().check(input);
});

test('duplicate writes trigger replanning with no payload in the receipt',async()=>{
  const {WriteFence}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>declarations}]});
  const input={action:'TYPING',text:'test value'};
  const writes=new WriteFence(),replies=[];
  writes.record(input,true);
  let calls=0;
  const actor={snapshot:()=>({id:String(++calls),name:'type',args:{text:input.text}}),reply:(_,r)=>replies.push(r)};
  const next=await decide({actor,runtime,observation:{step:4,jpeg:'abc'},signal:new AbortController().signal,
    note(){},writes,step:()=>assert.fail('duplicate posted')});
  assert.equal(next,null);
  assert.deepEqual(replies,Array(3).fill({posted:false,status:'duplicate_input_check_focus'}));
});

test('the compact screenshot tool surface retains every mouse primitive without an implicit click',()=>{
  const {toolsFor}=require('../benchmarks/verified.cjs');
  assert.equal(toolsFor('baseline'),declarations);
  assert.equal(toolsFor('slots'),declarations);
  assert.deepEqual(toolsFor('focus').map(t=>t.name),['key','type','scroll','wait','finish','fail','pointer']);
  for(const kind of ['click','double_click','right_click','move','drag_to']){
    const point='400,610';
    assert.deepEqual(command('pointer',{kind,point}),command(kind,{point}));
  }
  for(const kind of [undefined,'','constructor','toString','key','type','finish','wait','press']){
    assert.throws(()=>command('pointer',{kind,point:'123,20'}),/pointer kind/);
  }
  assert.throws(()=>command('pointer',{kind:'click',point:'1001,3'}),/point/);
});

test('Pi refuses ambiguous pointer requests, then passes the validated primitive to the operator',async()=>{
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('focus')}]});
  const inputs=[],replies=[],queue=[
    {id:'bad',name:'pointer',args:{point:'50,30'}},
    {id:'legacy',name:'click',args:{point:'50,30'}},
    {id:'ok',name:'pointer',args:{point:'500,500',kind:'move'}}
  ];
  const actor={snapshot:()=>queue.shift(),reply:(id,r)=>replies.push([id,r])};
  const next=await decide({actor,runtime,signal:new AbortController().signal,observation:{jpeg:'before',step:0},
    note(){},step:input=>{inputs.push(input);return {type:'observation',step:1,jpeg:'after'}}});
  assert.equal(next.step,1);
  assert.deepEqual(inputs,[{action:'MOVE_TO',x:960,y:540}]);
  assert.deepEqual(replies.map(([id,r])=>[id,r.posted,r.action]),
    [['bad',false,undefined],['legacy',false,undefined],['ok',true,'move']]);
});
