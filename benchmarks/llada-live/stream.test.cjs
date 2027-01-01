'use strict';

const assert=require('node:assert/strict');
const test=require('node:test');
const {connect}=require('./stream.cjs');
const {Duplex,nextBinding}=require('./duplex.cjs');
const {admission}=require('./admission.cjs');
const {createSandbox}=require('./sandbox.cjs');
const {quantiles}=require('./replay.cjs');

const ready={type:'ready',chunk_ms:400,sample_rate:16000,delegation_mode:'preview'};
const step=text=>({kind:'write_row',args:{row:1,text}});
const chunk=(seq,goal)=>({type:'chunk',seq,state:'response',delegations:[{content:goal}]});
async function setup(t,decide=assert.fail){
  const box=createSandbox({editor:['']});
  t.after(box.dispose);
  const task=await Duplex.create({model:'offline',plan:[step('old')],driver:box.driver,
      plugin:box.plugin,playback:{clear(){},confirm(){}}});
  const history=[];
  const stream=connect({task,decide,note:type=>history.push(type)});
  return {stream,task,box,history};
}
test('only live delegations on the current ordered stream can update a plan',async t=>{
  const slow=Promise.withResolvers();
  const {stream,task,box,history}=await setup(t,async([goal])=>goal==='old'?slow.promise:
    {kind:'revise',from:0,remove:1,steps:[step('new')]});
  stream.receive(ready);
  stream.receive(chunk(0,'old'));
  const late=stream.settled();
  assert.equal(task.view().held,true);
  stream.receive({type:'text',text:'Cancel'});
  stream.receive({type:'task',content:'Cancel'});
  stream.receive({type:'cancel_audio',epoch:4});
  stream.receive({type:'chunk',seq:1,state:'backchannel'});
  assert.equal(task.view().held,true);
  const block=stream.input(Buffer.alloc(12800));
  assert.equal(block.length,25600);
  stream.receive(chunk(2,'new'));
  await stream.settled();
  slow.resolve({kind:'cancel'});
  await late;
  assert.equal(stream.closed,false);
  assert.deepEqual(history,['delegate.accepted','delegate.retired']);
  const state=task.view();
  await task.step(nextBinding(state));
  assert.ok(box.judge(['new']));
  assert.equal(box.writes.length,1);
});
test('hard stop still fences a disconnected delegation even with no new PCM',async t=>{
  const {stream,task,box}=await setup(t);
  stream.receive(ready);
  stream.receive(chunk(1,'【停止】'));
  await stream.settled();
  assert.ok(stream.closed);
  assert.equal(task.view().status,'cancelled');
  assert.equal(box.writes.length,0);
});
test('missing handshake, invalid protocol and unclassified delegation fail closed',async t=>{
  for(const which of ['early','skipped','undecided']){
    const {stream,task}=await setup(t,async()=>({kind:'unknown'}));
    if(which==='early')assert.throws(()=>stream.receive(chunk(0,'x')),/handshake/);
    else {
      stream.receive(ready);
      if(which==='skipped')assert.throws(()=>stream.receive({type:'input_skipped'}),/halted/);
      else {stream.receive(chunk(0,'x'));await stream.settled()}
    }
    assert.ok(stream.closed);
    assert.equal(task.view().status,'cancelled');
  }
});
test('fresh speech retires an unclassified older utterance while holding writes',async t=>{
  const {task}=await setup(t),turns=[];
  const gate=admission(task,{onset:t=>turns.push(t)});
  const signal=Buffer.alloc(640,16),quiet=Buffer.alloc(640);
  for(let i=0;i<22;i++)gate.input(i<2||i>=20?signal:quiet,i*20);
  assert.equal(turns.length,2);
  assert.ok(turns[0].token.signal.aborted);
  assert.deepEqual(turns.map(t=>t.detected),[40,440]);
  await assert.rejects(gate.decision(turns[0].token,{kind:'ack'}),/Expired/);
  assert.equal(task.view().held,true);
  await gate.decision(turns[1].token,{kind:'ack'});
  assert.equal(task.view().held,false);
  assert.throws(()=>gate.input(signal,60),/ordered/);
});
test('a lost result retires its old binding even when readback proves no write',async t=>{
  const {task,box}=await setup(t);
  const old=nextBinding(task.view());
  box.driver.issue=()=>{throw Error('unknown')};
  await assert.rejects(task.step(old),/unknown/);
  await task.resolve(task.begin(),{kind:'resume'});
  await assert.rejects(task.step(old),/admission/);
});
test('quantiles preserve missing data and nearest-rank tails',()=>{
  assert.equal(quantiles([]),null);
  assert.deepEqual(quantiles([9,3,2,4]),{n:4,p50:3.5,p95:9});
});

const audioPacket=epoch=>({type:'audio_packet',packet:{type:'audio',epoch,
  speech_id:'voice',samples:960,audio_samples_end:960,sample_rate:24000,
  pcm_f32_base64:Buffer.alloc(3840).toString('base64')}});
test('local VAD holds the next playout slice, ACK resumes and silence discards',async t=>{
  for(const kind of ['ack','silence']){
    const {task,stream}=await setup(t);
    stream.receive(ready);
    stream.receive(audioPacket(0));
    const first=stream.nextAudio();
    assert.equal(first.pcm.length,480*4);
    const sent=[];
    let turn;
    const gate=admission(task,{onset:x=>{turn=x},playout:{
      holdAudio:stream.holdAudio,releaseAudio:stream.releaseAudio,send:x=>sent.push(x)}});
    for(let i=0;i<2;i++)gate.input(Buffer.alloc(640,16),i*20);
    assert.equal(turn.detected,40);
    assert.equal(stream.played(first),null);
    assert.equal(stream.nextAudio(),null);
    assert.ok(task.view().held);
    await gate.decision(turn.token,{kind});
    assert.equal(task.view().held,false);
    assert.equal(task.view().revision,0);
    if(kind==='ack'){
      assert.equal(stream.played(stream.nextAudio()).played_samples,960);
      assert.deepEqual(sent,[]);
    }else{
      assert.deepEqual(sent,[{type:'interrupt'}]);
      assert.equal(stream.nextAudio(),null);
      assert.equal(stream.receive(audioPacket(0)),undefined);
      assert.equal(stream.nextAudio(),null);
      stream.receive({type:'cancel_audio',epoch:1});
      assert.deepEqual(stream.receive(audioPacket(1)),{type:'interrupt'});
      assert.equal(stream.receive(audioPacket(1)),undefined);
      assert.equal(stream.nextAudio(),null);
      assert.equal(task.view().revision,0);
    }
  }
});
test('old holds cannot discard audio in a later epoch or release newer holds',async t=>{
  const {stream}=await setup(t);
  stream.receive(ready);
  const first=stream.holdAudio(),second=stream.holdAudio();
  stream.receive({type:'cancel_audio',epoch:1});
  stream.receive(audioPacket(1));
  assert.equal(stream.releaseAudio(first),null);
  assert.equal(stream.nextAudio(),null);
  assert.equal(stream.releaseAudio(second,{discard:true}),null);
  assert.equal(stream.nextAudio().epoch,1);
});

test('a speech-only turn cannot replace the plan with a late second delegation',async t=>{
  const {task,stream,box,history}=await setup(t);
  stream.receive(ready);
  let token;
  const gate=admission(task,{onset:event=>{token=event.token},playout:{
    holdAudio:stream.holdAudio,releaseAudio:stream.releaseAudio,send(){} }});
  const speak=i=>gate.input(Buffer.alloc(640,16),i*20);
  speak(0);speak(1);
  stream.receive(chunk(0,'replace order'));
  assert.ok(task.view().held);
  await gate.decision(token,{kind:'silence'});
  stream.receive(chunk(1,'change the order again'));
  assert.equal(history.filter(x=>x==='delegate.unbound').length,2);
  assert.equal(task.view().revision,0);
  await task.step(nextBinding(task.view()));
  assert.ok(box.judge(['old']));
  assert.equal(box.writes.length,1);
});
test('a confirmed revision reopens delegation and an explicit stop always wins',async t=>{
  const {stream,task}=await setup(t,async()=>({kind:'ack'}));
  stream.receive(ready);
  const ticket=stream.holdAudio();
  stream.releaseAudio(ticket,{kind:'ack'});
  stream.receive(chunk(0,'ignore'));
  assert.equal(stream.settled(),null);
  const next=stream.holdAudio();
  await task.resolve(task.begin(),{kind:'revise',from:0,remove:1,steps:[step('new')]});
  stream.releaseAudio(next,{kind:'revise',discard:true});
  stream.receive(chunk(1,'continue'));
  assert.ok(stream.settled());
  await stream.settled();
  stream.holdAudio();
  stream.receive(chunk(2,'【停止】'));
  await stream.settled();
  assert.equal(task.view().status,'cancelled');
});
