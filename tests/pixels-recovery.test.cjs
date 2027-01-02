'use strict';
// Run the real Pi dispatch, callback and receipt path. Isolate the wire,
// audio fixture and macOS child before loading the controller.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');
const rtc=require('../FlagDive/rtc/transport.cjs');
const audio=require('../FlagDive/solo/presentation.cjs');

async function setup(t,err,output,observe,x11){
  const replies=[],commands=[],log=[],start=Promise.withResolvers();
  let frame;
  t.mock.method(rtc,'RTCTransport',function(options){
    if(x11)assert.equal(options.native76,x11.profile==='native76');
    frame=(f,send=true)=>{
      options.note('capture',{...f,mono_ms:f.captured});
      if(send)options.shown(f);
    };
  });
  t.mock.method(audio,'wavPCM',()=>Buffer.alloc(32000));
  t.mock.method(require('node:child_process'),'execFile',(_,args,_options,cb)=>({
    stdin:{on(){},end(data){
      assert.equal(args[0],'--pixel-input');
      commands.push(JSON.parse(data));
      queueMicrotask(()=>cb(err,output));
    }}
  }));
  t.mock.method(Realtime.prototype,'connect',function(){
    this.transport();
    this.samples=32000;
    this.state='ready';
    this.respond=(id,r)=>replies.push({id,r});
    start.resolve(this);
  });
  const path=require.resolve('../FlagDive/plugins/computer/pixels.cjs');
  delete require.cache[path];
  const {runPixels}=require(path);
  const abort=new AbortController();
  t.after(()=>{delete require.cache[path];abort.abort()});
  const result=runPixels({manifest:'mock',signal:abort.signal,observe,x11,note:type=>log.push(type)});
  const voice=await Promise.race([start.promise,result]);
  const call=(id,name,args={})=>{
    frame({id,app:'example',stamp:'scope',captured:performance.now()});
    return voice.onCall(id,name,args);
  };
  return {commands,replies,log,voice,call,result,frame,abort};
}

test('a pre-event policy denial allows a different model call but never replays the input',async t=>{
  const f=await setup(t,{code:77},'not-posted\n');
  await f.call('one','key',{key:'cmd+a'});
  assert.equal(f.replies[0].r.posted,false);
  assert.equal(f.voice.state,'ready');
  await f.call('two','finish');
  assert.equal(f.replies[1].r.ok,true);
  assert.equal(f.commands.length,1);
  assert.equal(f.log.filter(type=>type==='pi.dispatch').length,2);
  assert.ok(!f.log.includes('input.sent'));
  f.voice.close();
  assert.equal((await f.result).stats.errors,0);
});

test('Omni reports only the editor key grant on a preflight veto and sends no key',async t=>{
  const f=await setup(t,null,'{}',undefined,{executable:'/mock',profile:'omni'});
  const {receipt}=require('../FlagDive/solo/omni.cjs');
  f.voice.samples=40000;
  await f.call('shortcut','key',{key:'ctrl+v'});
  const result=f.replies[0].r;
  assert.equal(result,require('../FlagDive/plugins/computer/x11.cjs').keyDenial);
  assert.deepEqual(receipt(result),{posted:false,status:'outside_input_grant',
    editor_keys:['ctrl+a','ctrl+z','ctrl+s','backspace']});
  assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.editor_keys));
  assert.deepEqual(receipt({...result,editor_keys:['private']}),{posted:false,status:'outside_input_grant'});
  await f.call('other','type',{text:'private'.repeat(16)});
  assert.equal(receipt(f.replies[1].r).editor_keys,undefined);
  assert.equal(f.commands.length,0);
  f.voice.close();await f.result;
});

test('uncertain input closes the session and blocks later writes',async t=>{
  const f=await setup(t,{code:1},'changed');
  await f.call('one','type',{text:'first'});
  assert.equal(f.voice.state,'closed');
  assert.equal(f.replies.length,0);
  await f.call('two','type',{text:'second'});
  assert.equal(f.commands.length,1);
  assert.equal((await f.result).stats.errors,1);
});

for(const reason of ['inputChanged','modifierHeld','missingBinding']){
  test('native '+reason+' retires the session without a retry or success receipt',async t=>{
    const f=await setup(t,{code:1},reason+'\n');
    await f.call('old','type',{text:'first'});
    await f.call('late','type',{text:'second'});
    const result=await f.result;
    assert.equal(f.voice.state,'closed');
    assert.equal(result.stop,reason);
    assert.equal(result.stats.errors,1);
    assert.equal(result.done,false);
    assert.equal(f.commands.length,1);
    assert.equal(f.replies.length,0);
    assert.ok(f.log.includes('input.stopped'));
    assert.ok(!f.log.includes('input.sent'));
  });
}

test('speaking, repeated refusals and a late call never cross the dispatch limit',async t=>{
  const f=await setup(t,{code:77},'not-posted');
  f.voice.samples=16000;
  for(let i=0;i<3;i++)await f.call('early'+i,'type',{text:'too soon'});
  assert.equal(f.commands.length,0);
  f.voice.samples=32000;
  for(let i=0;i<4;i++)await f.call('late'+i,'key',{key:'cmd+a'});
  assert.equal(f.commands.length,3);
  assert.equal(f.replies.at(-1).r.ok,false);
});

test('out-of-range coordinates return bounds without a suggested point or a native post',async t=>{
  const f=await setup(t,{code:77},'not-posted');
  await f.call('bad','double_click',{x:10000,y:10000});
  assert.equal(f.commands.length,0);
  assert.equal(f.replies[0].r.posted,false);
  assert.match(f.replies[0].r.reason,/0 到 1000/);
  assert.equal(f.replies[0].r.elements,undefined);
  await f.call('retry','double_click',{x:0,y:1000});
  assert.equal(f.commands.length,1);
  assert.equal(f.commands[0].x,0);
  assert.equal(f.commands[0].y,1000);
});

test('changing the requested text does not bypass a previous write refusal',async t=>{
  const f=await setup(t,{code:77},'not-posted');
  await f.call('one','type',{text:'original'});
  await f.call('two','type',{text:'changed'});
  assert.equal(f.commands.length,1);
  assert.equal(f.replies[1].r.posted,false);
  assert.equal(f.voice.state,'ready');
});

// Advance the media clock without timers, files, sockets or UI input.
async function duringResponse(t,step,observe){
  let now=0,fixture;
  t.mock.method(performance,'now',()=>now);
  t.mock.method(require('node:timers/promises'),'setTimeout',async ms=>{
    now+=ms;
    fixture.frame({stamp:'scope',app:'example',captured:now});
    step(fixture,now);
  });
  fixture=await setup(t,null,'{}',observe);
  fixture.voice.emit('wire',{kind:'response.function_call_arguments.done',call_id:'a',response_id:'first'});
  await fixture.call('a','click',{x:500,y:500});
  return {...fixture,now};
}

test('a first click observes the hybrid window before the spoken response ends',async t=>{
  let reads=0;
  const f=await duringResponse(t,({voice},ms)=>{
    if(ms===300||ms===460)voice.emit('wire',{kind:'response.done',response_id:ms===300?'other':'first'});
  },async()=>{reads++;return [{role:'example'}]});
  assert.equal(f.now,220);
  assert.equal(reads,1);
  assert.equal(f.replies.length,1);
  assert.equal(f.replies[0].r.elements[0].role,'example');
  assert.equal(f.commands.length,1);
});

test('a fresh delivered slot allows the receipt before the spoken response ends',async t=>{
  const f=await duringResponse(t,()=>{});
  assert.equal(f.now,220);
  assert.equal(f.replies.length,1);
  assert.equal(f.replies[0].r.elements,undefined);
  assert.equal(f.commands.length,1);
});

async function switchWithNote(t,observe){
  let now=0,f;
  t.mock.method(performance,'now',()=>now);
  t.mock.method(require('node:timers/promises'),'setTimeout',async ms=>{
    now+=ms;
    f.frame({stamp:'destination',app:'new',captured:now});
  });
  f=await setup(t,null,'{}',observe);
  await f.call('first','switch_app',{steps:1,note:'model data'});
  assert.deepEqual(f.commands,[{action:'key',key:'cmd+tab',stamp:'scope'}]);
  assert.deepEqual(f.replies[0].r.memory.notes,['model data']);
  return f.replies[0].r;
}

test('a direct first switch can carry text from both authorized views only in B',async t=>{
  const reads=[];
  const r=await switchWithNote(t,async app=>{
    reads.push(app);
    return [{text:app+' visible'}];
  });
  assert.deepEqual(reads,['example','new']);
  assert.deepEqual(r.memory.prior_visible_data,['example visible']);
  assert.deepEqual(r.elements,[{text:'new visible'}]);
});

test('C retains only model-provided text and neither view identity',async t=>{
  const r=await switchWithNote(t);
  assert.doesNotMatch(JSON.stringify(r),/elements|prior_visible_data|scope|destination|example/);
});

test('losing focus during departing AX read prevents the switch and drops the read',async t=>{
  const f=await setup(t,null,'{}',async()=>{
    f.frame({stamp:'changed',app:'another',captured:performance.now()});
    return [{text:'stale data'}];
  });
  await f.call('first','switch_app',{steps:1,note:'old note'});
  assert.equal(f.commands.length,0);
  assert.equal(f.replies[0].r.posted,false);
  assert.doesNotMatch(JSON.stringify(f.replies),/stale data|old note/);
});

test('scope changing during AX lookup prevents a stale receipt',async t=>{
  let moved;
  const f=await duringResponse(t,({frame},ms)=>{
    moved=()=>frame({stamp:'changed',app:'other',captured:ms},false);
  },async()=>{moved();return [{role:'stale'}]});
  assert.equal(f.voice.state,'closed');
  assert.equal(f.commands.length,1);
  assert.equal(f.replies.length,0);
});

test('a fresh local capture cannot authorize a different window than the delivered frame',async t=>{
  const f=await setup(t,null,'{}');
  f.frame({app:'example',stamp:'a',captured:performance.now()});
  f.frame({app:'other',stamp:'b',captured:performance.now()},false);
  await f.voice.onCall('a','click',{x:1,y:1});
  assert.equal(f.commands.length,0);
  assert.equal(f.replies[0].r.posted,false);
});

test('an identical consecutive click is refused without inventing a double click',async t=>{
  const f=await duringResponse(t,()=>{});
  await f.call('next','click',{x:500,y:500});
  assert.equal(f.commands.length,1);
  assert.equal(f.replies[1].r.posted,false);
});

test('a busy executor cannot pass a second action while media continues or after takeover',async t=>{
  const f=await setup(t,null,'{}');
  const first=f.call('first','double_click',{x:23,y:45});
  await require('node:timers/promises').setTimeout(20);
  assert.ok(f.log.includes('input.sent'));
  for(let i=0;i<10;i++)f.frame({id:i,stamp:'scope',app:'example',captured:performance.now()});
  assert.ok(f.log.filter(e=>e==='capture').length>=10);
  await f.call('second','type',{text:'blocked'});
  assert.equal(f.replies.at(-1).r.ok,false);
  f.abort.abort();
  await first;
  assert.equal(f.commands.length,1);
  assert.equal(f.replies.length,1);
  assert.equal(f.voice.state,'closed');
});

test('pre-speech attempts do not drain the 12 post-speech actions or reach Pi',async t=>{
  const f=await setup(t,{code:77},'not-posted');
  f.voice.samples=16000;
  for(let i=0;i<13;i++)await f.call('early'+i,'click',{x:22,y:11});
  assert.equal(f.log.filter(e=>e==='pi.dispatch').length,0);
  f.voice.samples=32000;
  await f.call('after','click',{x:33,y:44});
  assert.equal(f.commands.length,1);
  assert.equal(f.log.filter(e=>e==='pi.dispatch').length,1);
});

test('a result waiting for server consumption refuses rather than queues another write',async t=>{
  const f=await setup(t,null,'{}');
  f.voice.calls.set('old','received');
  await f.call('new','type',{text:'blocked'});
  assert.equal(f.commands.length,0);
  assert.equal(f.replies[0].r.posted,false);
  f.voice.calls.set('old','applied');
  await f.call('done','finish');
  assert.deepEqual(f.replies.map(e=>e.id),['new','done']);
});

for(const profile of ['omni','native76'])
test(profile+' serializes burst calls through Pi and never grades its own finish',async t=>{
  let now=0,f;
  t.mock.method(performance,'now',()=>now);
  t.mock.method(require('node:timers/promises'),'setTimeout',async ms=>{
    now+=ms;
    f.frame({stamp:'editor',epoch:1,app:'X11',captured:now,changed:true});
  });
  f=await setup(t,null,'{}',undefined,{executable:'/mock',profile});
  assert.equal(f.voice.omni,profile==='omni');
  f.voice.samples=32000;
  await f.call('early','type',{text:'premature'});
  assert.equal(f.commands.length,0);
  f.voice.samples=40000;
  f.frame({stamp:'source',epoch:1,app:'X11',captured:now});
  const pending=f.voice.onCall('activate','click',{point:'300,300'});
  f.voice.onCall('edit','type',{text:'example'});
  f.voice.onCall('save','key',{key:'ctrl+s'});
  f.voice.onCall('verify','finish',{});
  await pending;
  assert.deepEqual(f.commands.map(c=>c.action),['click','type','key']);
  assert.deepEqual(f.commands.map(c=>c.stamp),['source','editor','editor']);
  assert.deepEqual(f.replies.map(x=>x.id),['early','activate','edit','save','verify']);
  assert.deepEqual(f.replies.at(-1).r,{verification:'pending'});
  assert.equal(f.log.filter(t=>t==='pi.dispatch').length,4);
  assert.equal(f.log.filter(t=>t==='input.resumed').length,3);
  f.voice.close();
  assert.equal((await f.result).done,false);
});

test('a local click miss retires queued edits despite unrelated pixel activity and accepts a new location',async t=>{
  let now=0,f;
  t.mock.method(performance,'now',()=>now);
  t.mock.method(require('node:timers/promises'),'setTimeout',async ms=>{
    now+=ms;
    f.frame({stamp:'scope',app:'X11',captured:now,changed:true});
  });
  f=await setup(t,null,'{"x":512,"y":384,"effect":"none"}',undefined,
    {executable:'/mock',profile:'omni',grounding:true});
  f.voice.samples=40000;
  const first=f.call('miss','click',{point:'500,500'});
  f.voice.onCall('edit','type',{text:'old'});
  await first;
  assert.equal(f.replies[0].r.local_change,false);
  assert.equal(f.replies[1].r.posted,false);
  assert.equal(f.commands.length,1);
  assert.equal(f.commands[0].verify,true);
  await f.call('near','click',{point:'502,501'});
  await f.call('early','finish');
  assert.equal(f.commands.length,1);
  assert.ok(!f.log.includes('verification.requested'));
  await f.call('different','click',{point:'660,500'});
  assert.deepEqual(f.commands.map(c=>c.x),[500,660]);
  f.voice.close();
  await f.result;
});

test('popup key refusal allows a fresh model proposal without replaying or blacklisting the editor',async t=>{
  const f=await setup(t,{code:77},'not-posted:obstructed\n',undefined,
    {executable:'/mock',profile:'omni',grounding:true});
  f.voice.samples=40000;
  for(const id of ['first','second']){
    f.frame({stamp:'editor',serial:400,app:'X11',captured:performance.now()});
    await f.voice.onCall(id,'type',{text:id});
    assert.equal(f.replies.at(-1).r.posted,false);
    assert.deepEqual(f.replies.at(-1).r,{posted:false,status:'obstructed'});
    assert.equal(f.voice.state,'ready');
  }
  assert.deepEqual(f.commands.map(c=>c.text),['first','second']);
  assert.ok(!f.log.includes('input.sent'));
  f.voice.close();
  await f.result;
});

test('a cancelled early finish prompts a fresh decision after speech without replaying input',async t=>{
  let stream;
  t.mock.method(rtc,'streamRTC',async callbacks=>{stream=callbacks});
  const f=await setup(t,null,'{}',undefined,{executable:'/mock',profile:'omni',originalClock:true});
  const v=f.voice,markers=[];
  v.post=m=>markers.push(m);
  v.canRemind=true;
  v.emit('ready',{});
  v.samples=31040;
  const window=id=>f.frame({id,stamp:'source',epoch:1,app:'X11',captured:performance.now()});
  window(1);
  v.calls.set('old','received');
  v.emit('tool_call',{id:'old'});
  await v.onCall('old','finish',{});
  assert.equal(f.replies[0].r.posted,false);
  assert.deepEqual(f.replies[0].r,{posted:false,status:'listening'});
  v.emit('tool_result',{id:'old',result:f.replies[0].r});
  v.emit('wire',{kind:'response.done',status:'cancelled'});
  v.samples=32000;
  stream.onSpeech(Buffer.alloc(640),true);
  v.emit('unit.done',{});
  window(2);
  stream.onSilence();
  v.emit('unit.done',{});
  stream.onSilence();
  assert.deepEqual(markers,[]);
  v.calls.set('old','applied');
  v.emit('tool.applied',{id:'old',unit_id:'unit_1'});
  stream.onSilence();
  stream.onSilence();
  assert.deepEqual(markers,[{type:'rtc.speech_end'}]);
  assert.deepEqual(f.commands,[]);
  assert.equal(f.log.filter(k=>k==='speech.reconsider').length,1);
  v.close();
  await f.result;
});

test('a consumed focus receipt after recovery asks for a new call without posting a write',async t=>{
  let stream,now=0,f;
  const show=stamp=>f.frame({stamp,epoch:1,app:'X11',captured:now});
  t.mock.method(rtc,'streamRTC',async callbacks=>{stream=callbacks});
  t.mock.method(performance,'now',()=>now);
  t.mock.method(require('node:timers/promises'),'setTimeout',async ms=>{
    now+=ms;
    show('editor');
  });
  f=await setup(t,null,'{}',undefined,{executable:'/mock',profile:'omni'});
  const v=f.voice,markers=[];
  v.post=m=>markers.push(m);
  v.canRemind=true;
  v.emit('ready',{});
  v.samples=40000;
  let n=0;
  const advance=(steps,stamp)=>{
    for(let i=0;i<steps;i++){
      now+=1000;show(stamp);v.emit('unit.done',{});stream.finish(++n);
    }
  };
  advance(4,'source');
  v.emit('tool_call',{id:'denied'});
  await v.onCall('denied','key',{key:'ctrl+s'});
  v.emit('tool_result',{id:'denied',result:f.replies.at(-1).r});
  v.emit('tool.applied',{id:'denied',unit_id:'unit_4'});
  advance(3,'source');
  v.emit('tool_call',{id:'focus'});
  await v.onCall('focus','click',{point:'750,500'});
  v.emit('tool_result',{id:'focus',result:f.replies.at(-1).r});
  advance(2,'editor');
  assert.deepEqual(markers,[{type:'rtc.retry'}]);
  v.emit('tool.applied',{id:'focus',unit_id:'unit_9'});
  advance(4,'editor');
  assert.deepEqual(markers,[{type:'rtc.retry'},{type:'rtc.focus'}]);
  assert.deepEqual(f.commands.map(c=>c.action),['click']);
  v.close();await f.result;
});

test('a redundant click after switching can keep a queued edit only with fresh keyboard focus',async t=>{
  let now=0,f;
  t.mock.method(performance,'now',()=>now);
  t.mock.method(require('node:timers/promises'),'setTimeout',async ms=>{
    now+=ms;f.frame({stamp:'editor',epoch:1,app:'X11',captured:now});
  });
  f=await setup(t,null,'{"x":750,"y":360,"effect":"focused"}',undefined,
    {executable:'/mock',profile:'omni',grounding:true});
  f.voice.samples=40000;
  f.frame({stamp:'source',epoch:1,app:'X11',captured:now});
  await f.voice.onCall('switch','switch_app',{});
  const click=f.voice.onCall('click','click',{point:'733,469'});
  f.voice.onCall('edit','type',{text:'test'});
  await click;
  assert.deepEqual(f.commands.map(c=>c.action),['key','click','type']);
  assert.equal(f.commands[1].checkFocus,true);
  assert.equal(f.commands[2].requireFocus,true);
  assert.equal(f.replies[1].r.local_change,false);
  f.voice.close();await f.result;
});
