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
  t.mock.method(scoped,'createScoped',async()=>({
    tools:[{name:'type',parameters:{properties:{},required:[]}}],
    canRead:name=>name==='focus',ack(){},async dispatch(id,name,args){
      actions.push({id,name,args});
      return {ok:true,request:'立即调用',version:1};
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
  const run=require(key).runPixels({manifest:'mock',scoped:options,signal:ac.signal,recover:true,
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
  f.voice.samples=64000;
  f.voice.calls.set('read','waiting');
  await f.voice.onCall('read','focus',{target:'desk'});
  const receipt=JSON.parse(f.posts[0].item.output);
  assert.equal(receipt.version,1);
  assert.match(receipt.request,/先听完/);
  assert.doesNotMatch(receipt.request,/立即/);
  assert.equal(f.events.filter(e=>e.type==='scoped.listening').length,1);
});
