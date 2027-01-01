'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {validate,setting}=require('../FlagDive/gateway.cjs');
const {Realtime,model}=require('../FlagDive/solo/realtime.cjs');
const {editorReady}=require('../FlagDive/solo/tools.cjs');
const {RTCTransport}=require('../FlagDive/rtc/transport.cjs');

test('FlagDive configuration takes precedence over legacy shell variables',()=>{
  const env={SKY_SEND_HZ:'5'};
  assert.equal(setting('SEND_HZ',env),'5');
  assert.equal(setting('SEND_HZ',{...env,FLAGDIVE_SEND_HZ:'10'}),'10');
  assert.equal(setting('SEND_HZ',{...env,FLAGDIVE_SEND_HZ:''}),'');
  assert.equal(setting('RTC_PYTHON',env),undefined);
});
test('gateway accepts private IPv4 literals only',()=>{
  for(const ip of ['10.0.0.1','192.168.1.2','172.31.255.42'])assert.equal(validate(ip),ip);
  for(const ip of ['','example.invalid','8.8.8.8','172.32.0.1','10.1.2.256','-v','127.0.0.1'])
    assert.throws(()=>validate(ip));
});
test('save readiness requires the whole field and the insertion point at its end',()=>{
  const ok={app:'TextEdit',text:'示例-42',caretAtEnd:true,selectedAll:false};
  assert.equal(editorReady(ok,ok.text),true);
  for(const x of [{app:'Preview'},{selectedAll:true},{caretAtEnd:false},{caretAtEnd:undefined},{text:'示例'}])
    assert.equal(editorReady({...ok,...x},ok.text),false);
});
for(const hz of [1,5,10])test('RTC sample timestamps share the 16 kHz PCM clock at '+hz+' FPS',t=>{
  const sent=[];
  const s=new Realtime({tools:[],hz,transport:()=>{},emit(){},onClose(){}});
  s.ws={readyState:1,bufferedAmount:0,send:x=>sent.push(JSON.parse(x)),terminate(){}};
  s.start=performance.now();s.state='connecting';
  t.after(()=>s.close());
  s.event({type:'session.created',session:{model}});
  assert.equal(sent.shift().session.sglang.stack_frames,hz);
  const format={max_stack_frames:60,max_frames_per_unit:hz,max_bytes:524288,types:['image/jpeg']};
  s.event({type:'session.updated',session:{model,tools:[],audio:{input:{format:{rate:16000}},
    output:{format:{rate:24000}}},sglang:{granted:{native_full_duplex:true,native_unit_ms:1000,input_image_format:format}}}});
  assert.throws(()=>s.input(Buffer.alloc(640)),/missing image/);
  for(let i=0;i<50;i++){
    if(i%(50/hz)===0)s.sample();
    s.input(Buffer.alloc(640));
  }
  assert.equal(sent.filter(e=>e.audio).length,50);
  assert.deepEqual(sent.filter(e=>!e.audio),Array.from({length:hz},(_,index)=>
      ({type:'rtc.sample',index,t_ms:index*1000/hz})));
});
test('local OCR never enters the Realtime socket or the benchmark trace',()=>{
  const log=[],observations=[];
  const t=Object.assign(Object.create(RTCTransport.prototype),{frames:new Map(),
    observed:o=>observations.push(o),note:(...info)=>log.push(info)});
  const o={type:'rtc.vision',id:12,cells:[{text:'local preview'}]};
  assert.throws(()=>t.handle(o),/unverified/);
  t.handle({type:'rtc.capture',id:12,app:'Preview'});
  t.handle(o);
  assert.equal(observations[0].cells[0].text,'local preview');
  assert.ok(!JSON.stringify(log).includes('local preview'));
});
test('a neutral transition frame cannot unlock a tool',()=>{
  const now=performance.now();
  const t=Object.assign(Object.create(RTCTransport.prototype),{frames:new Map(),sent:new Map(),
    shown(){assert.fail('unverified window')},note(){}});
  t.handle({type:'rtc.capture',id:3,app:'Mask'});
  t.sent.set(0,{t_ms:0,at:now,skew:0});
  const slot={type:'rtc.slot',index:0,capture_id:3,t_ms:0,rx_age_ms:12};
  t.handle(slot);
  assert.throws(()=>t.handle(slot),/late RTC frame/);
});

test('pixel traces correlate server failures, receipts and outputs without replaying summaries',()=>{
  const log=[],calls=[];
  const s=new Realtime({scope:'pixels',tools:[{name:'click'}],
    emit:(type,data)=>log.push({type,...data}),onCall:(...a)=>calls.push(a)});
  s.state='ready';s.sessionId='local-test-id';
  s.event({type:'response.done',event_id:'summary',response:{id:'turn',status:'completed',
    output:[{type:'function_call',name:'click',arguments:'private text'}]}});
  assert.deepEqual(log[0].output_types,['function_call']);
  assert.equal(log[0].session_id,'local-test-id');
  assert.ok(log[0].unix_ms>0);
  assert.equal(calls.length,0);
  assert.throws(()=>s.event({type:'error',event_id:'bad',error:{code:'invalid_function_call',
    message:'private text'}}),/invalid_function_call/);
  assert.equal(log[1].event_id,'bad');
  assert.equal(log[1].error_code,'invalid_function_call');
  assert.equal(JSON.stringify(log).includes('private text'),false);
  s.respond=()=>true;
  s.event({type:'response.function_call_arguments.done',event_id:'malformed',name:'click',
    arguments:'private text',call_id:'one'});
  assert.equal(log.at(-1).type,'argument.rejected');
  assert.equal(calls.length,0);
  s.event({type:'response.function_call_arguments.done',event_id:'parsed',name:'click',
    arguments:'{"x":50,"y":10}',call_id:'two'});
  assert.equal(calls.length,1);
});

test('an FC barrier waits for unit and result, without waiting for next-unit consumption',async t=>{
  const {waitForUnit}=require('../FlagDive/rtc/transport.cjs');
  const voice={state:'ready',units:0,calls:new Map([['a','waiting']])};
  let advanced=false;
  const gate=waitForUnit(voice,1).then(()=>{advanced=true});
  t.after(()=>{voice.state='closed'});
  const delay=require('node:timers/promises').setTimeout;
  await delay(12);
  assert.equal(advanced,false);
  voice.units=1;
  await delay(12);
  assert.equal(advanced,false);
  voice.calls.set('a','sent');
  await gate;
  assert.equal(advanced,true);
  await assert.rejects(waitForUnit(voice,0),/unit mismatch/);
});

test('continuous PCM and image slots advance during an outstanding function call',async t=>{
  const {streamRTC}=require('../FlagDive/rtc/transport.cjs');
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const samples=[];
  const voice={state:'ready',ws:{},units:0,hz:10,samples:0,calls:new Map([['pending','waiting']]),
    input(){this.samples+=320;return true},sample(){samples.push(this.samples)},end(){this.state='done'}};
  // Use a virtual timer before loading the transport so no hardware clock
  // or actual connection participates in this test.
  t.mock.method(require('node:timers/promises'),'setTimeout',async ms=>{now+=ms});
  const file=require.resolve('../FlagDive/rtc/transport.cjs');
  const cached=require.cache[file];
  delete require.cache[file];
  t.after(()=>{require.cache[file]=cached});
  const rtc=require(file);
  assert.notEqual(rtc.streamRTC,streamRTC);
  await rtc.streamRTC({voice,pcm:Buffer.alloc(32000),start(){},finish:n=>n>=3});
  assert.deepEqual(samples,Array.from({length:30},(_,n)=>n*1600));
  assert.equal(voice.samples,48000);
  assert.equal(now,3000);
  assert.equal(voice.state,'done');
});

test('scoped transcript markup spanning deltas is contained per response and never dispatched',()=>{
  const log=[],speech=[],calls=[];
  const s=new Realtime({scope:'scoped',tools:[{name:'open_text'}],
    emit:(type,event)=>log.push({type,...event}),onCall:(...args)=>calls.push(args),
    onSpeech:e=>speech.push(e)});
  s.state='ready';
  const delta=(response_id,delta)=>s.event({type:'response.output_audio_transcript.delta',response_id,delta});
  delta('first','请稍等<fun');
  delta('other','正常');
  delta('first','ction name="open_text"><param name="id">secret');
  delta('first','</param></function>');
  delta('other',' 3 < 5');
  s.event({type:'response.output_audio_transcript.done',response_id:'first',transcript:'secret'});
  s.event({type:'response.done',response:{id:'first',status:'completed',output:[{type:'message'}]}});
  assert.deepEqual(calls,[]);
  assert.equal(s.calls.size,0);
  assert.equal(log.filter(e=>e.type==='transcript.markup').length,1);
  assert.equal(log.find(e=>e.type==='transcript.markup').response_id,'first');
  assert.equal(speech.map(e=>e.delta).join(''),'请稍等正常 3 < 5');
  assert.doesNotMatch(JSON.stringify([log,speech]),/secret|<fun|<param/);
  s.event({type:'response.function_call_arguments.done',response_id:'other',
    name:'open_text',call_id:'fresh',arguments:'{"id":"only"}'});
  assert.deepEqual(calls,[['fresh','open_text',{id:'only'}]]);
});

test('every split of a tool tag is quarantined without promoting a message to an action',()=>{
  const {Transcript}=require('../FlagDive/solo/transcript.cjs');
  for(const tag of ['<function name="x">','<tool_call>','<PARAM name="x">']){
    for(let cut=1;cut<tag.length;cut++){
      const t=new Transcript();
      const a=t.push('a','before'+tag.slice(0,cut));
      const b=t.push('a',tag.slice(cut)+'private');
      assert.equal(a.text+b.text,'before');
      assert.equal(b.blocked,true);
      assert.equal(t.push('b','< 4').text,'< 4');
      t.end('a');
      assert.equal(t.push('a','after').text,'after');
    }
  }
});

test('late calls fail closed with a separate cause from unknown tools or reused IDs',()=>{
  const events=[];
  const s=new Realtime({scope:'scoped',tools:[{name:'type'}],onCall:()=>assert.fail('blocked call'),
    emit:(kind,data)=>events.push({kind,...data})});
  const e={type:'response.function_call_arguments.done',call_id:'1',name:'type',arguments:'{"text":"private"}'};
  s.state='draining';
  assert.throws(()=>s.event(e),/outside ready state: draining/);
  assert.equal(events.at(-1).phase,'draining');
  assert.equal(events.at(-1).declared,true);
  s.state='ready';
  assert.throws(()=>s.event({...e,name:'unknown'}),/undeclared tool/);
  assert.throws(()=>s.event({...e,call_id:''}),/invalid call id/);
  s.calls.set('1','applied');
  assert.throws(()=>s.event(e),/duplicate call id/);
  assert.doesNotMatch(JSON.stringify(events),/private/);
});

test('split JSON tool signatures stay out of speech and cannot trigger a tool',()=>{
  const {Transcript}=require('../FlagDive/solo/transcript.cjs');
  const signature='{ "name": "computer", "arguments":{"point":[1,2]}}';
  for(let cut=1;cut<signature.length;cut++){
    const t=new Transcript(['computer']);
    const a=t.push('a','前缀'+signature.slice(0,cut));
    const b=t.push('a',signature.slice(cut));
    assert.equal(a.text+b.text,'前缀');
    assert.equal(a.format??b.format,'json');
    assert.ok(t.blocked('a'));
    assert.equal(t.push('b','{"name":"person"}').text,'{"name":"person"}');
    t.end('a');
    assert.equal(t.blocked('a'),false);
  }
  const heard=[],calls=[],log=[];
  const s=new Realtime({scope:'pixels',tools:[{name:'click'}],onCall:e=>calls.push(e),
    onSpeech:e=>heard.push(e.delta),emit:(type,e)=>log.push({type,...e})});
  s.state='ready';
  s.event({type:'response.output_audio_transcript.delta',response_id:'a',delta:signature});
  for(const response_id of ['a','b'])
    s.event({type:'response.output_audio.delta',response_id,delta:'audio-'+response_id});
  assert.deepEqual(heard,['audio-b']);
  assert.deepEqual(calls,[]);
  assert.equal(log.find(e=>e.type==='transcript.markup').format,'json');
  assert.doesNotMatch(JSON.stringify(log),/arguments|point/);
});

test('isolated Omni transport never invents a result ACK or accepts a missing output',()=>{
  for(const omni of [true,false]){
    const messages=[],events=[];
    const s=new Realtime({omni,transport:()=>{},scope:'pixels',hz:10,
      tools:[{name:'click',description:'Click',parameters:{type:'object'}}],
      emit:(type,d)=>events.push({type,...d}),onCall(){}});
    s.ws={readyState:1,bufferedAmount:0,send:x=>messages.push(JSON.parse(x)),close(){}};
    s.state='connecting';
    s.event({type:'session.created',session:{model}});
    const cfg=messages[0].session;
    assert.equal(cfg.sglang.stack_frames,10);
    assert.equal(Boolean(cfg.instructions),omni);
    if(omni){
      assert.equal(cfg.sglang.sampling,undefined);
      const defs=JSON.parse(cfg.sglang.post_audio_instructions.split('<tools>').at(-1).split('</tools>')[0]);
      assert.deepEqual(defs.map(t=>t.function.name),['click']);
    }else assert.equal(cfg.sglang.post_audio_instructions,undefined);
    s.state='ready';
    s.event({type:'response.function_call_arguments.done',call_id:'a',name:'click',arguments:'{}'});
    assert.ok(s.respond('a',{posted:true}));
    assert.equal(s.respond('a',{posted:true}),false);
    assert.equal(s.calls.get('a'),omni?'unconfirmed':'sent');
    assert.equal(events.some(e=>e.type==='tool.applied'),false);
    s.state='closing';
    s.calls.set('b','waiting');
    assert.throws(()=>s.event({type:'session.closed'}),/unapplied/);
    s.calls.delete('b');
    if(!omni){
      assert.throws(()=>s.event({type:'session.closed'}),/unapplied/);
      s.event({type:'conversation.item.done',item:{type:'function_call_output',call_id:'a',status:'completed'}});
    }
    s.event({type:'session.closed'});
    assert.equal(events.at(-1).unconfirmed,omni?1:0);
  }
  assert.throws(()=>new Realtime({tools:[],omni:true,scope:'scoped',hz:10,transport:()=>{}}),/profile/);
});

test('one empty terminal Omni unit advances neither PCM time nor decisions',()=>{
  const events=[];
  const s=new Realtime({omni:true,scope:'pixels',transport:()=>{},hz:10,
    tools:[],emit:(type,d)=>events.push({type,...d})});
  const unit=(t_start_ms,duration_ms)=>s.event({type:'sglang.unit.done',
    sglang:{media_time:{t_start_ms,duration_ms}}});
  Object.assign(s,{state:'ready',units:2,samples:32000,packets:100,accepted:20,frames:20});
  assert.throws(()=>unit(2000,0),/clock/);
  s.state='draining';
  assert.throws(()=>unit(1000,0),/clock/);
  assert.throws(()=>unit(2000,20),/clock/);
  unit(2000,0);
  assert.equal(events.at(-1).type,'unit.eos');
  assert.equal(s.units,2);
  assert.throws(()=>unit(2000,0),/clock/);
  assert.throws(()=>unit(2000,1000),/clock/);
  s.post=o=>assert.equal(o.type,'session.close');
  s.event({type:'sglang.input_audio.drained',consumed_ms:2000,accepted_end_ms:2000});
  assert.equal(events.at(-1).units,2);
});

test('negotiated Omni receipts must be accepted then consumed in a real unit',t=>{
  const events=[];
  const s=new Realtime({tools:[],omni:true,scope:'pixels',hz:10,transport:()=>{},
    emit:(kind,data)=>events.push([kind,data]),onClose(){}});
  t.after(()=>s.close());
  s.ws={readyState:1,bufferedAmount:0,send(){},terminate(){}};
  s.start=performance.now();s.state='configuring';
  s.event({type:'session.updated',session:{model,tools:[],audio:{input:{format:{rate:16000}},
    output:{format:{rate:24000}}},sglang:{granted:{native_full_duplex:true,native_unit_ms:1000,
      supports_text_injection:true,tool_result_receipts:true,
      input_image_format:{max_stack_frames:10,max_frames_per_unit:10,types:['image/jpeg']}}}}});
  assert.equal(s.canRemind,true);
  s.calls.set('x','waiting');s.respond('x',{posted:false});
  assert.equal(s.calls.get('x'),'sent');
  const item={call_id:'x',type:'function_call_output'};
  const added={type:'conversation.item.added',item};
  const done={type:'conversation.item.done',item:{...item,status:'completed'},sglang:{unit_id:'unit_5'}};
  assert.throws(()=>s.event(done),/receipt order/);
  s.event(added);
  assert.throws(()=>s.event(added),/unexpected result/);
  assert.throws(()=>s.event({...done,sglang:{}}),/receipt order/);
  s.event(done);
  assert.deepEqual(events.at(-1),['tool.applied',{id:'x',unit_id:'unit_5'}]);
  assert.throws(()=>s.event(done),/unexpected result/);
});

for(const unitMs of [500,200,100])test('Omni '+unitMs+' ms keeps 10 FPS and rejects mismatched clocks',t=>{
  const sent=[],events=[];
  const s=new Realtime({tools:[],scope:'pixels',hz:10,omni:true,unitMs,transport:()=>{},
    emit:(kind,data)=>events.push({kind,...data}),onClose(){}});
  s.ws={readyState:1,bufferedAmount:0,send:x=>sent.push(JSON.parse(x)),terminate(){},close(){}};
  s.start=performance.now();s.state='connecting';
  t.after(()=>s.close());
  s.event({type:'session.created',session:{model}});
  const cfg=sent.shift().session;
  assert.equal(cfg.sglang.stack_frames,unitMs/100);
  assert.equal(cfg.sglang.timebase.native_unit_ms,unitMs);
  const grant=ms=>({type:'session.updated',session:{model,tools:[],audio:{input:{format:{rate:16000}},
    output:{format:{rate:24000}}},sglang:{granted:{native_full_duplex:true,native_unit_ms:ms,
      input_image_format:{max_stack_frames:10,max_frames_per_unit:unitMs/100,max_bytes:524288,types:['image/jpeg']}}}}});
  assert.throws(()=>s.event(grant(1000)),/incompatible/);
  s.event(grant(unitMs));
  const unit=(start,ms)=>({type:'sglang.unit.done',sglang:{media_time:{t_start_ms:start,duration_ms:ms}}});
  assert.throws(()=>s.event(unit(0,1000)),/clock mismatch/);
  for(let i=0;i<50;i++){
    if(i%5===0){s.sample();s.event({type:'sglang.input_image.accepted'})}
    s.input(Buffer.alloc(640));
    s.event({type:'sglang.input_audio.accepted',seq:i,accepted_end_ms:(i+1)*20});
    if(((i+1)*20)%unitMs===0)s.event(unit((i+1)*20-unitMs,unitMs));
  }
  assert.equal(s.units,1000/unitMs);
  assert.equal(s.accepted,10);
  s.end();
  s.event(unit(1000,0));
  s.event({type:'sglang.input_audio.drained',consumed_ms:1000,accepted_end_ms:1000});
  assert.equal(s.state,'closing');
  assert.equal(events.find(e=>e.kind==='ready').video_hz,10);
});

test('short native units are opt-in for Omni at 10 Hz only',()=>{
  for(const p of [{unitMs:50,omni:true},{unitMs:200},{unitMs:100,omni:true,hz:5}]){
    assert.throws(()=>new Realtime({tools:[],scope:'pixels',transport:()=>{},hz:10,...p}),/invalid/);
  }
});

test('Omni masks the view during bounded return jitter and requires a fresh slot to resume',t=>{
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const shown=[],log=[];
  const r=Object.assign(Object.create(RTCTransport.prototype),{frames:new Map(),sent:new Map(),omni:true,
    start:0,note:(type,d)=>log.push({type,...d}),shown:f=>shown.push(f.id),child:{stdin:{write(){}}}});
  function queue(i){
    now=i*100;
    r.handle({type:'rtc.capture',id:i,app:'X11'});
    r.send(JSON.stringify({type:'rtc.sample',t_ms:now,index:i}));
  }
  function reply(i){
    r.handle({type:'rtc.slot',index:i,capture_id:i,t_ms:i*100,rx_age_ms:30});
  }
  for(let i=0;i<8;i++)queue(i);
  for(let i=0;i<6;i++)reply(i);
  assert.deepEqual(shown,[]);
  assert.equal(log.filter(e=>e.retired).length,6);
  reply(6);reply(7);
  assert.deepEqual(shown,[6,7]);
  for(const type of ['rtc.backpressure','rtc.caught_up'])assert.equal(log.filter(e=>e.type===type).length,1);
  for(let i=8;i<17;i++)queue(i);
  assert.throws(()=>queue(17),/pacing stalled/);
  assert.deepEqual(log.at(-1),{type:'rtc.stall',index:17,skew_ms:0,outstanding:9,oldest_ms:900,
    late:false,full:true});
  r.sent.clear();
  now=2051;
  assert.throws(()=>r.send(JSON.stringify({type:'rtc.sample',t_ms:1700,index:17})),/pacing stalled/);
  assert.deepEqual(log.at(-1),{type:'rtc.stall',index:17,skew_ms:351,outstanding:0,oldest_ms:0,
    late:true,full:false});
});

test('only one empty terminal finish is retired after an applied finish, never a mutation',()=>{
  const events=[];
  const s=new Realtime({omni:true,scope:'pixels',hz:10,transport:()=>{},tools:[{name:'finish'},{name:'type'}],
    emit:k=>events.push(k),onCall:()=>assert.fail('dispatched late call')});
  const e={type:'response.function_call_arguments.done',name:'finish',call_id:'late',arguments:'{}'};
  s.receipts=true;s.state='ready';s.calls.set('first','received');s.sealFinish('first');
  s.state='draining';
  assert.throws(()=>s.event(e),/outside ready/);
  s.state='ready';s.calls.set('first','applied');s.sealFinish('first');s.state='draining';
  for(const bad of [{name:'type'},{call_id:'first'},{arguments:'{"x":1}'}])
    assert.throws(()=>s.event({...e,...bad}),/outside ready/);
  s.event(e);
  assert.equal(events.at(-1),'finish.retired');
  assert.equal(s.calls.size,1);
  assert.throws(()=>s.event({...e,call_id:'again'}),/outside ready/);
});

test('Omni sends status facts without narratable instructions or an invented verdict',()=>{
  const messages=[],events=[];
  const s=new Realtime({omni:true,transport:()=>{},scope:'pixels',hz:10,tools:[],
    emit:(type,d)=>events.push({type,...d})});
  s.ws={readyState:1,bufferedAmount:0,send:x=>messages.push(JSON.parse(x))};
  s.state='ready';
  for(const facts of [
    {posted:false,status:'listening'},
    {posted:false,status:'obstructed'},
    {posted:false,status:'no_edit'},
    {posted:true,action:'click',window_changed:false,local_change:false,status:'focused'},
    {posted:true,action:'type',window_changed:false},
    {posted:true,action:'click',window_changed:true},
    {posted:true,action:'click',point:'99,21',window_changed:false,local_change:true},
    {posted:true,action:'key',status:'save_sent'},
    {verification:'pending'}
  ]){
    const id=String(messages.length);
    s.calls.set(id,'waiting');
    assert.ok(s.respond(id,{...facts,request:'do not read',reason:'private detail',text:'hidden'}));
    const {item}=messages.at(-1);
    assert.equal(item.call_id,id);
    const expected=facts.status==='listening'?{posted:false,reason:'语音未结束'}:
      facts.status==='no_edit'?{posted:false,reason:'未输入，无法保存'}:
      facts.local_change||facts.status==='save_sent'?{...facts,next:'finish_if_complete'}:facts;
    assert.deepEqual(JSON.parse(item.output),expected);
    assert.equal(JSON.stringify(events.at(-1).result),item.output);
    assert.equal(s.respond(id,facts),false);
  }
});

test('a received finish waits at the last full unit and advances only if still unconsumed',async t=>{
  const file=require.resolve('../FlagDive/rtc/transport.cjs');
  const cached=require.cache[file];
  delete require.cache[file];
  t.after(()=>{require.cache[file]=cached});
  let now=0,voice,consume;
  t.mock.method(performance,'now',()=>now);
  t.mock.method(require('node:timers/promises'),'setTimeout',async ms=>{
    now+=ms;
    if(now>=1250&&voice.units===0)voice.units=1;
    if(now>=2300)voice.units=2;
    if(voice.units===consume)voice.calls.set('finish','applied');
  });
  const {streamRTC}=require(file);
  for(consume of [1,2]){
    now=0;
    const samples=[],gates=[];
    voice={state:'ready',ws:{},units:0,hz:10,samples:0,calls:new Map([['finish','received']]),
      input(){this.samples+=320;return true},sample(){samples.push(now)},
      emit(type){gates.push(type)},end(){this.state='done'}};
    await streamRTC({voice,pcm:Buffer.alloc(0),start(){},
      terminalPending:()=>voice.calls.get('finish')==='received',
      finish:()=>voice.calls.get('finish')==='applied'});
    assert.equal(voice.state,'done');
    assert.equal(samples.length,10*consume);
    assert.equal(voice.samples,16000*consume);
    assert.deepEqual(gates,Array(consume).fill('fc.terminal'));
    assert.ok(samples.every((time,i)=>!i||time-samples[i-1]>=100));
  }
});

test('full Omni return window pauses recorded slots, resumes without a burst, and bounds a lost return',async t=>{
  const file=require.resolve('../FlagDive/rtc/transport.cjs'),cached=require.cache[file];
  delete require.cache[file];
  t.after(()=>{require.cache[file]=cached});
  let now=0,voice,release;
  t.mock.method(performance,'now',()=>now);
  t.mock.method(require('node:timers/promises'),'setTimeout',async ms=>{
    now+=ms;
    if(now>=release)voice.ws.sent.clear();
  });
  const {streamRTC}=require(file);
  for(release of [1300,Infinity]){
    now=0;
    const slots=[],events=[];
    voice={state:'ready',ws:{sent:new Map()},omni:true,frames:0,hz:10,samples:0,
      sample(){slots.push(now);this.ws.sent.set(this.frames++,now)},
      input(){this.samples+=320;return true},emit:(k,d)=>events.push([k,d]),end(){this.state='done'}};
    const run=streamRTC({voice,pcm:Buffer.alloc(0),start(){},finish:n=>n>=2});
    if(!isFinite(release)){
      await assert.rejects(run,/recovery timeout/);
      assert.equal(slots.length,9);
      assert.equal(now,1900);
    }else{
      await run;
      assert.deepEqual(events,[['rtc.pacing_resumed',{index:9,pause_ms:400}]]);
      assert.equal(voice.samples,32000);
      assert.equal(slots.length,20);
      assert.ok(slots.every((ms,i)=>i===0||ms-slots[i-1]>=100));
    }
  }
});

test('Arena retires a capture gap and resumes only after a newer timely image',t=>{
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const shown=[],log=[];
  const r=Object.assign(Object.create(RTCTransport.prototype),{frames:new Map(),sent:new Map(),omni:true,arena:true,
    start:0,note:(type,d)=>log.push({type,...d}),shown:(f,index)=>shown.push([f.id,index]),child:{stdin:{write(){}}}});
  const capture=(id,capture_ms)=>r.handle({type:'rtc.capture',id,capture_ms,app:'Chromium'});
  const queue=i=>r.send(JSON.stringify({type:'rtc.sample',t_ms:i*100,index:i}));
  const ack=(i,id)=>r.handle({type:'rtc.slot',index:i,capture_id:id,t_ms:i*100,rx_age_ms:12});
  capture(1,50);
  queue(0);
  ack(0,1);
  now=300;
  queue(3);
  assert.equal(r.lagging,true);
  r.handle({type:'rtc.gap',last:1,index:3,rx_age_ms:398});
  ack(3,1);
  now=400;
  queue(4);
  capture(2,350);
  ack(4,2);
  assert.deepEqual(shown,[[1,0]]);
  now=500;
  queue(5);
  capture(3,50);
  ack(5,3);
  assert.deepEqual(shown,[[1,0],[3,5]]);
  assert.equal(log.filter(e=>e.type==='rtc.caught_up').length,1);
  assert.throws(()=>r.handle({type:'rtc.gap',last:2,index:5}),/invalid RTC gap/);
});
