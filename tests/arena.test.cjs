'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Realtime,model}=require('../FlagDive/solo/realtime.cjs');
const {tools,action}=require('../benchmarks/actions.cjs');

test('A device mention alone grants no key action and the policy never picks a target',()=>{
  const {controls}=require('../benchmarks/actions.cjs');
  for(const owl of [true,false]){
    const p=controls('Use the screen, keyboard and mouse. Choose an item.',owl);
    assert.deepEqual(p.declarations,tools(owl).filter(t=>t.name!=='key'));
    assert.throws(()=>p.check(action('key',{key:'Enter'})),/key_not_authorized/);
    assert.throws(()=>p.check(action('key',{key:'5'})),/key_not_authorized/);
    assert.equal(p.check(action('click',{point:'331,120'})),undefined);
  }
});

test('Explicit keyboard intent keeps controls available without advertising unrelated keys',()=>{
  const {controls}=require('../benchmarks/actions.cjs');
  const p=controls('Use arrows and Enter. Type a number.');
  const key=p.declarations.find(t=>t.name==='key');
  assert.ok(key);
  assert.doesNotMatch(JSON.stringify(key),/Space|Tab|Escape/);
  for(const k of ['ArrowUp','Enter','5'])p.check(action('key',{key:k}));
  for(const k of ['Escape','Space','Tab'])assert.throws(()=>p.check(action('key',{key:k})),/key_not_authorized/);
  controls('Press Space on cue').check(action('key',{key:'Space'}));
  assert.throws(()=>new Realtime({scope:'desktop',arenaPolicy:'grounded',tools:[]}),/invalid live policy/);
});

test('Bounded input has no browser action for watch and gates extended primitives by intent',()=>{
  const {controls}=require('../benchmarks/actions.cjs');
  const p=controls('Select an icon.',true,true);
  assert.deepEqual(p.declarations.map(t=>t.name),['click','finish','watch']);
  assert.throws(()=>action('watch',{}),/invalid input/);
  for(const text of ['a'.repeat(25),'\n','<script>','evil\0',';'])assert.throws(()=>action('type',{text}));
  assert.deepEqual(action('type',{text:'=1+2'}),{action:'type',text:'=1+2'});
  const q=controls('Hold the pointer, drag and type a value.',false,true);
  assert.ok(q.declarations.some(t=>t.name==='release'));
  assert.ok(q.declarations.some(t=>t.name==='type'));
  assert.throws(()=>action('hold',{control:'ctrl+w'}));
  assert.deepEqual(action('hold',{control:'z'}),{action:'hold',key:'z'});
  q.posted(action('hold',{control:'120,700'}));
  assert.throws(()=>q.check(action('move',{point:'120,700'})),/pointer_already_there/);
  q.check(action('move',{point:'121,700'}));
  q.posted(action('drag',{start:'0,0',end:'302,401'}));
  assert.throws(()=>q.check(action('move',{point:'302,401'})),/pointer_already_there/);
  q.check(action('click',{point:'302,401'}));
});

test('Arena maps both edges, refuses off-image guesses and shortcuts',()=>{
  assert.deepEqual(action('click',{point:'500, 500'}),{action:'click',at:[640,400]});
  assert.deepEqual(action('drag',{start:'0,0',end:'1000,1000'}),{action:'drag',at:[0,0],end:[1279,799]});
  for(const point of ['-1,0','1,1001','0,0,0','0.2,0.2','',{},null])assert.throws(()=>action('click',{point}));
  for(const key of ['Cmd+Q','Ctrl+W','F12','Alt','AB',''])assert.throws(()=>action('key',{key}));
  assert.equal(action('key',{key:'ArrowUp'}).key,'ArrowUp');
  assert.throws(()=>action('switch_app',{}));
  assert.throws(()=>action('click',{target:'supplied by locator only'}));
  assert.deepEqual(tools(true)[0].parameters.required,['target']);
  assert.deepEqual(tools()[0].parameters.required,['point']);
});

test('Arena has a dedicated tool, prompt, clock and service policy',t=>{
  const options={scope:'arena',taskPrompt:'Opaque official prompt — '.repeat(38),hz:10,transport(){},
    tools:tools(),emit(){},onClose(){}};
  for(const bad of [{tools:[{name:'observe'}]},{tools:[{name:'request_plan'}]},{hz:5},
    {taskPrompt:''},{taskPrompt:undefined},{transport:null},{quiet:true},{unitMs:200,omni:true}]){
    assert.throws(()=>new Realtime({...options,...bad}));
  }
  for(const omni of [false,true]){
    let session,brief;
    const s=new Realtime({...options,omni,quiet:omni});
    t.after(()=>s.close());
    s.ws={readyState:1,bufferedAmount:0,send:line=>{const m=JSON.parse(line);if(m.session)session=m.session;else brief=m.item},terminate(){}};
    s.state='connecting';
    s.event({type:'session.created',session:{model}});
    if(omni)assert.ok(!session.instructions.includes(options.taskPrompt));
    else {
      assert.equal(session.instructions,undefined);
      assert.equal(session.tools.filter(t=>t.description.includes('User task part')).map(t=>t.description.split(/User task part [0-9]+:\n/)[1]).join(''),options.taskPrompt);
      assert.ok(session.tools.every(t=>Buffer.byteLength(t.description)<=512));
    }
    assert.equal(session.sglang.stack_frames,10);
    assert.equal(session.sglang.sampling?.force_listen_count,omni?601:undefined);
    assert.equal(Boolean(session.sglang.post_audio_instructions),omni);
    assert.deepEqual(session.tools.map(x=>x.name),['click','move','drag','key','finish']);
    const granted={native_full_duplex:true,native_unit_ms:1000,supports_text_injection:omni,
      sampling_parameters:['force_listen_count'],input_image_format:{types:['image/jpeg'],max_stack_frames:10,max_frames_per_unit:10}};
    s.start=performance.now();
    s.event({type:'session.updated',session:{...session,model,sglang:{...session.sglang,granted},
      audio:{input:{format:{rate:16000}},output:{format:{rate:24000}}}}});
    if(omni)assert.deepEqual(brief,{type:'message',role:'user',content:[{type:'input_text',text:options.taskPrompt}]});
    else assert.equal(brief,undefined);
  }
});

test('Unchanged screen limits a repeated key without assuming a goal or new target',()=>{
  const {InputGuard}=require('../benchmarks/actions.cjs');
  const guard=new InputGuard(),a={stamp:'a',epoch:1},b={stamp:'b',epoch:1};
  const cmd=action('key',{key:'1'});
  guard.record(cmd,a,a);
  guard.check(cmd,a);
  guard.record(cmd,a,a);
  assert.throws(()=>guard.check(cmd,a),/repeated_without_change/);
  guard.check(cmd,b);
  guard.check(action('key',{key:'2'}),a);
  guard.record(cmd,a,b);
  guard.check(cmd,a);
  assert.deepEqual(action('move',{point:'[500, 300]'}).at,[640,240]);
  assert.throws(()=>action('move',{point:'[500, 300'}));
});

test('Live Pi capacity is one pending proposal, retired on a changed, stale or cancelled view',async()=>{
  const {SerialActions}=require('../FlagDive/plugins/computer/serial.cjs');
  for(const mode of ['same','changed','stale','cancelled','expired']){
    const gate=Promise.withResolvers(),posted=[],refused=[];
    let frame={id:1,stamp:'a',epoch:2};
    const serial=new SerialActions({signal:new AbortController().signal,note(){},live:true,
      snapshot:()=>frame,refuse:id=>{refused.push(id)},
      execute:async id=>{posted.push(id);await gate.promise}});
    const running=serial.enqueue('a','key',{key:'a'});
    serial.enqueue('b','click',{point:'1,2'});
    serial.enqueue('c','move',{point:'3,4'});
    if(mode!=='stale')frame={...frame,id:2,stamp:mode==='changed'?'b':'a'};
    if(mode==='cancelled')serial.invalidate();
    if(mode==='expired')serial.queue[0].at-=501;
    gate.resolve();
    await running;
    assert.deepEqual(posted,mode==='same'?['a','b']:['a']);
    assert.deepEqual(refused,mode==='same'?['c']:['c','b']);
  }
});

test('Arena cutoff retires late proposals through drain without posting new results',()=>{
  const notes=[],wire=[];
  const s=new Realtime({scope:'arena',taskPrompt:'Task',tools:tools(),transport(){},hz:10,
    onCall:()=>assert.fail('late action'),onClose(){},emit:type=>notes.push(type)});
  s.state='ready';
  s.ws={readyState:1,bufferedAmount:0,send:line=>wire.push(JSON.parse(line).type),terminate(){}};
  const late=id=>s.event({type:'response.function_call_arguments.done',name:'click',call_id:id,arguments:'{}'});
  s.sealInputs();
  late('one');
  s.end();
  late('two');
  assert.throws(()=>late('two'),/late proposal/);
  assert.deepEqual(wire,['sglang.input_audio.end']);
  assert.equal(notes.filter(x=>x==='tool.retired').length,2);
  s.close();
});

test('Alternating ineffective actions exhaust the same-scene budget',()=>{
  const {InputGuard}=require('../benchmarks/actions.cjs');
  const guard=new InputGuard(),frame={stamp:'flat',epoch:1};
  const a=action('key',{key:'1'}),b=action('move',{point:'309,210'});
  for(const cmd of [a,b,a,b]){
    guard.check(cmd,frame);
    guard.record(cmd,frame,frame);
  }
  assert.throws(()=>guard.check(a,frame),/repeated_without_change/);
  assert.throws(()=>guard.check(b,frame),/repeated_without_change/);
  guard.check(action('click',{point:'309,210'}),frame);
  guard.check(a,{...frame,stamp:'updated'});
});

test('Revocation preserves a dispatched input when review was cut short',()=>{
  const {retirePending}=require('../benchmarks/actions.cjs');
  const results=[];
  const voice={calls:new Map([['a','waiting'],['b','waiting'],['c','waiting'],['d','applied']]),
    respond:(id,r)=>results.push([id,r])};
  retirePending(voice,new Set(['a']),'b');
  assert.deepEqual(results,[['a',{posted:true,status:'effect_unknown'}],
    ['b',{posted:false,status:'posting_unknown'}],['c',{posted:false,status:'cancelled'}]]);
});
