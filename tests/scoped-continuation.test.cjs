'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');
const rtc=require('../FlagDive/rtc/transport.cjs');
const audio=require('../FlagDive/solo/presentation.cjs');
const scoped=require('../FlagDive/plugins/computer/scoped.cjs');

// Drive the actual sample callbacks and Realtime call bookkeeping. No sockets or OS input.
async function fixture(t,options={}){
  const events=[],posts=[],actions=[],ac=new AbortController();
  const ready=Promise.withResolvers();
  let media,stream;
  t.mock.method(rtc,'RTCTransport',function(opts){media=opts});
  t.mock.method(rtc,'streamRTC',async opts=>{stream=opts;ready.resolve(opts.voice)});
  t.mock.method(audio,'wavPCM',()=>Buffer.alloc(320000));
  if(options.checkDraft)t.mock.method(require('../FlagDive/intent.cjs'),'Listener',function(){
    this.input=this.finish=this.close=()=>{};
  });
  t.mock.method(scoped,'createScoped',async()=>({
    tools:[{name:'type',parameters:{properties:{},required:[]}}],
    get revisionReady(){return options.verifiedMismatch},canRead:name=>name==='focus',ack(){},async dispatch(id,name,args){
      actions.push({id,name,args});
      if(options.repair)return {status:'needs_revision',pending:'revise',ok:false};
      return {ok:true,target:name==='open_text'?'source':args.target,request:'立即调用',version:1,...(options.checkDraft?{comparison:'aligned',pending:'write'}:options.plain?{pending:'write'}:{})};
    }
  }));
  t.mock.method(Realtime.prototype,'connect',function(){
    this.transport();
    this.state='ready';
    this.samples=160000;
    this.post=packet=>posts.push(packet);
    this.emit('ready',{});
  });
  const key=require.resolve('../FlagDive/plugins/computer/pixels.cjs');
  delete require.cache[key];
  t.after(()=>{ac.abort();delete require.cache[key]});
  const run=require(key).runPixels({manifest:'mock',scoped:options,signal:ac.signal,recover:!options.cuePCM&&!options.plain,cuePCM:options.cuePCM,
    note:(type,data)=>events.push({type,...data})});
  const voice=await Promise.race([ready.promise,run]);
  const show=(epoch=1,visible=true)=>{
    const f={app:visible?'desk':'Mask',stamp:visible?'one':null,epoch,mono_ms:performance.now()};
    media.note('capture',f);
    if(visible)media.shown({...f,captured:f.mono_ms});
  };
  show();
  const call=async id=>{
    voice.calls.set(id,'waiting');
    await voice.onCall(id,'type',{target:'editor',text:id+'-body'});
  };
  function end(){
    voice.samples=176000;
    stream.onSpeech(null,true);
  }
  return {events,posts,actions,ac,show,voice,call,end,stream};
}

test('a premature action receives one refusal after speech, only a new call may write',async t=>{
  const f=await fixture(t);
  await f.call('early');
  assert.equal(f.posts.length,0);
  assert.equal(f.stream.finish(5),false);
  f.end();
  assert.deepEqual(f.actions,[]);
  assert.equal(f.posts.length,1);
  const receipt=f.posts[0].item;
  assert.equal(receipt.call_id,'early');
  assert.equal(JSON.parse(receipt.output).posted,false);
  assert.doesNotMatch(receipt.output,/early-body/);
  assert.deepEqual(f.events.filter(e=>['scoped.defer','speech.end','scoped.resume','tool_result'].includes(e.type))
    .map(e=>e.type),['scoped.defer','speech.end','scoped.resume','tool_result']);
  f.voice.event({type:'conversation.item.done',item:{...receipt,status:'completed'}});
  await f.call('fresh');
  assert.deepEqual(f.actions.map(a=>a.args.text),['fresh-body']);
});

for(const reason of ['abort','epoch','mask']){
  test('no delayed prompt on '+reason,async t=>{
    const f=await fixture(t);
    await f.call('early');
    if(reason==='abort')f.ac.abort();
    else f.show(2,reason!=='mask');
    f.end();
    assert.equal(f.voice.state,'closed');
    assert.equal(f.posts.length,0);
    assert.equal(f.actions.length,0);
  });
}
test('a second early request never replaces the held ID',async t=>{
  const f=await fixture(t);
  await f.call('one');
  await f.call('two');
  assert.equal(f.posts[0].item.call_id,'two');
  f.end();
  assert.deepEqual(f.posts.map(p=>p.item.call_id),['two','one']);
  assert.equal(f.actions.length,0);
});
test('long waits, prior receipts, ranked and direct controls keep the immediate refusal',async t=>{
  for(const reason of ['long','prior','rank','direct'])await t.test(reason,async t=>{
    const f=await fixture(t,{[reason]:true});
    if(reason==='long')f.voice.samples=159680;
    if(reason==='prior')f.voice.calls.set('older','sent');
    await f.call('early');
    assert.equal(f.posts.length,1);
    f.end();
    assert.equal(f.posts.length,1);
    assert.equal(f.actions.length,0);
  });
});

test('an early read keeps evidence but never prompts immediate input during speech',async t=>{
  const f=await fixture(t);
  f.voice.emit('unit.done',{});
  f.voice.samples=64000;
  f.voice.calls.set('read','waiting');
  await f.voice.onCall('read','focus',{target:'desk'});
  const receipt=JSON.parse(f.posts[0].item.output);
  assert.equal(receipt.version,1);
  assert.match(receipt.request,/先听完/);
  assert.doesNotMatch(receipt.request,/立即/);
  assert.equal(f.events.filter(e=>e.type==='scoped.listening').length,1);
});

test('the warm-up unit cannot authorize a read even when sample transmission runs ahead',async t=>{
  const f=await fixture(t);
  f.voice.samples=22080;
  f.voice.calls.set('silent','waiting');
  await f.voice.onCall('silent','focus',{target:'desk'});
  assert.equal(f.actions.length,0);
  assert.equal(JSON.parse(f.posts[0].item.output).posted,false);
});

for(const opened of [false,true]){
  test('a speech-time open was refused, subsequent observed source: '+opened,async t=>{
    const f=await fixture(t);
    const open=async id=>{
      f.voice.calls.set(id,'waiting');
      await f.voice.onCall(id,'open_text',{id:'only'});
    };
    const acknowledge=()=>f.voice.event({type:'conversation.item.done',item:{...f.posts.at(-1).item,status:'completed'}});
    f.voice.samples=48000;
    await open('before');
    assert.equal(f.actions.length,0);
    acknowledge();
    f.end();
    if(opened){
      await open('after');
      acknowledge();
    }else{
      await f.call('unconfirmed');
      assert.equal(f.actions.length,0);
      const receipt=f.posts.at(-1).item;
      assert.equal(JSON.parse(receipt.output).posted,false);
      assert.doesNotMatch(receipt.output,/unconfirmed-body/);
      acknowledge();
    }
    await f.call('independent');
    assert.deepEqual(f.actions.filter(a=>a.name==='type').map(a=>a.args.text),['independent-body']);
  });
}

test('a stalled recorded session can finish the original PCM beyond the normal deadline',async t=>{
  const f=await fixture(t);
  f.end();
  for(let i=0;i<39;i++)f.voice.emit('unit.done',{});
  assert.equal(f.stream.finish(40),false);
  assert.equal(f.events.filter(e=>e.type==='recovery.start').length,1);
  assert.equal(f.stream.finish(55),false);
  for(let i=0;i<500;i++)f.stream.onSilence(Buffer.alloc(640));
  assert.equal(f.events.find(e=>e.type==='recovery.end').samples,160000);
  assert.deepEqual(f.actions,[]);
  assert.equal(f.stream.finish(77),true);
});

test('a write attempt prevents recovery even without a verified write receipt',async t=>{
  const f=await fixture(t);
  f.end();
  await f.call('original');
  f.voice.event({type:'conversation.item.done',item:{...f.posts.at(-1).item,status:'completed'}});
  for(let i=0;i<39;i++)f.voice.emit('unit.done',{});
  assert.equal(f.stream.finish(40),true);
  assert.equal(f.events.some(e=>e.type==='recovery.start'),false);
  assert.equal(f.actions.length,1);
});

test('a late call after narration beats replay without reusing transcript arguments',async t=>{
  const f=await fixture(t);
  f.end();
  const advance=n=>{for(let i=0;i<n;i++)f.voice.emit('unit.done',{})};
  advance(21);
  f.voice.emit('text',{text:'<function name="type">ignored</function>'});
  advance(3);
  assert.equal(f.stream.finish(25),false);
  assert.equal(f.events.some(e=>e.type==='scoped.grace'),true);
  assert.equal(f.events.some(e=>e.type==='recovery.start'),false);
  assert.equal(f.actions.length,0);
  await f.call('new');
  assert.deepEqual(f.actions.map(a=>a.args.text),['new-body']);
});

test('continuous narration cannot postpone inactivity forever',async t=>{
  const f=await fixture(t);
  f.end();
  for(let i=1;i<=29;i++){
    f.voice.emit('unit.done',{});
    f.voice.emit('text',{text:'still talking'});
    f.stream.finish(i+1);
  }
  assert.deepEqual(f.events.filter(e=>e.type==='recovery.start').map(e=>e.idle),[18]);
  assert.equal(f.actions.length,0);
});

test('a message ending at the 18-unit boundary leaves time for a distinct formal call',async t=>{
  const f=await fixture(t);
  f.end();
  for(let i=0;i<27;i++)f.voice.emit('unit.done',{});
  f.voice.emit('text',{response_id:'late',text:'working'});
  for(let i=0;i<2;i++)f.voice.emit('unit.done',{});
  f.voice.emit('wire',{kind:'response.done',status:'completed',response_id:'late',output_types:['message']});
  assert.equal(f.stream.finish(30),false);
  assert.ok(f.events.some(e=>e.type==='scoped.grace'&&e.handoff&&e.idle===18));
  assert.equal(f.events.some(e=>e.type==='recovery.start'),false);
  assert.deepEqual(f.actions,[]);
  await f.call('late-formal');
  assert.deepEqual(f.actions.map(a=>a.id),['late-formal']);
});

test('a concurrent old message cannot reserve a new action interval',async t=>{
  const f=await fixture(t);
  f.end();
  for(let i=0;i<29;i++)f.voice.emit('unit.done',{});
  f.voice.emit('text',{response_id:'latest',text:'speaking'});
  f.voice.emit('wire',{kind:'response.done',status:'completed',response_id:'old',output_types:['message']});
  f.stream.finish(30);
  assert.ok(f.events.some(e=>e.type==='recovery.start'));
});

for(const mode of ['ack','not consumed','drift','late call']){
  test('a decision timeout is scoped to the consumed comparison: '+mode,async t=>{
    const f=await fixture(t,{checkDraft:true});
    f.end();
    const advance=n=>{for(let i=0;i<n;i++)f.voice.emit('unit.done',{})};
    advance(12);
    f.voice.calls.set('page','waiting');
    await f.voice.onCall('page','focus',{target:'desk'});
    if(mode!=='not consumed')f.voice.event({type:'conversation.item.done',item:{...f.posts[0].item,status:'completed'}});
    advance(5);
    assert.equal(f.stream.finish(17),false);
    assert.equal(f.events.some(e=>e.type==='recovery.start'),false);
    if(mode==='drift')f.show(2);
    if(mode==='late call')await f.call('new');
    advance(1);
    f.stream.finish(18);
    const starts=f.events.filter(e=>e.type==='recovery.start');
    assert.deepEqual(starts.map(e=>e.receipt),mode==='ack'?['page']:[]);
    if(mode==='ack'){
      await f.call('during-replay');
      assert.deepEqual(f.actions.map(a=>a.id),['page']);
      f.show(2);
      assert.throws(()=>f.stream.onSilence(Buffer.alloc(640)),/Scope changed/);
    }
  });
}

for(const mode of ['repair','read','unconfirmed','unknown','moved','late','aborted']){
  test('single recorded reminder after a consumed receipt: '+mode,async t=>{
    const repair=mode!=='read';
    const f=await fixture(t,{cuePCM:Buffer.alloc(1280,7),checkDraft:true,commitDraft:true,repair,verifiedMismatch:mode!=='unknown'});
    f.end();
    const advance=n=>{for(let i=0;i<n;i++)f.voice.emit('unit.done',{})};
    advance(12);
    if(repair)await f.call('draft');
    else{
      f.voice.calls.set('draft','waiting');
      await f.voice.onCall('draft','focus',{target:'desk'});
    }
    if(mode!=='unconfirmed')f.voice.event({type:'conversation.item.done',item:{...f.posts[0].item,status:'completed'}});
    if(mode==='moved')f.show(2);
    if(mode==='aborted')f.ac.abort();
    advance(repair?2:4);
    f.stream.finish(16);
    const count=type=>f.events.filter(e=>e.type===type).length;
    assert.equal(count('cue.start'),0);
    advance(1);
    f.stream.finish(17);
    const should=['repair','read','late'].includes(mode);
    assert.equal(count('cue.start'),Number(should));
    assert.equal(f.actions.length,1);
    if(!should)return;
    const buf=Buffer.alloc(640);
    f.stream.onSilence(buf);
    assert.ok(buf.every(x=>x===7));
    if(mode==='late'){
      await f.call('fresh');
      assert.equal(count('cue.cancel'),1);
      assert.deepEqual(f.actions.map(a=>a.id),['draft','fresh']);
    }else{
      f.stream.onSilence(buf);
      assert.equal(count('cue.end'),1);
      advance(7);
      f.stream.finish(24);
      assert.equal(count('cue.start'),1);
      assert.equal(f.actions.length,1);
    }
    assert.equal(count('recovery.start'),0);
  });
}

for(const mode of ['late-call','quiet','moved','hard-limit']){
  test('drain waits for the in-flight unit after narration on a read ACK: '+mode,async t=>{
    const f=await fixture(t,{plain:true});
    f.end();
    const advance=n=>{for(let i=0;i<n;i++)f.voice.emit('unit.done',{})};
    advance(26);
    f.voice.calls.set('page','waiting');
    await f.voice.onCall('page','focus',{target:'desk'});
    f.voice.event({type:'conversation.item.done',item:{...f.posts[0].item,status:'completed'}});
    advance(16);
    if(mode!=='quiet')f.voice.emit('text',{response_id:'speaking',text:'computed'});
    advance(2);
    if(mode==='moved')f.show(2);
    assert.equal(f.stream.finish(45),['quiet','moved'].includes(mode));
    if(mode==='late-call'){
      await f.call('new');
      assert.deepEqual(f.actions.map(a=>a.id),['page','new']);
    }
    if(mode==='hard-limit'){
      advance(2);
      f.voice.emit('text',{response_id:'speaking',text:'still speaking'});
      assert.equal(f.stream.finish(47),true);
    }
  });
}
