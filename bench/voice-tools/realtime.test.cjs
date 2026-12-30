'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {WebSocket}=require('../../FlagDive/duplex.cjs');
const {Realtime,model}=require('../../FlagDive/solo/realtime.cjs');
const {checkFrame}=require('../../FlagDive/solo/native-stream.cjs');
const {definitions}=require('../../FlagDive/solo/tools.cjs');
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function fake(t,hz,serverHz=hz){
  const sent=[], emitted=[], calls=[], tools=definitions(false);
  const rt=new Realtime({hz,tools,emit:(...x)=>emitted.push(x),onCall:(...x)=>calls.push(x),onClose(){}});
  rt.ws={readyState:WebSocket.OPEN,bufferedAmount:0,send:s=>sent.push(JSON.parse(s)),terminate(){},close(){}};
  t.after(()=>rt.close());
  rt.state='connecting';rt.start=performance.now();
  rt.event({type:'session.created',session:{model}});
  const ack={type:'session.updated',session:{model,tools,audio:{input:{format:{rate:16000}},output:{format:{rate:24000}}},
    sglang:{granted:{native_full_duplex:true,native_unit_ms:1000,
      input_image_format:{max_stack_frames:serverHz,max_frames_per_unit:serverHz,max_bytes:524288,types:['image/png']}}}}};
  return {rt,sent,emitted,calls,ack};
}
test('native negotiation requires explicit high-rate support and never offers delegation',t=>{
  const {rt,sent,ack}=fake(t,5,1);
  assert.equal(sent[0].session.sglang.stack_frames,5);
  assert.deepEqual(sent[0].session.tools.map(x=>x.name),['switch_app','calculator_keys','save_text']);
  assert.throws(()=>rt.event(ack),/incompatible/);
  assert.throws(()=>rt.event({type:'error',error:{message:'Only 1 is available'}}),/Only 1/);
});
for(const hz of [1,5])test('simulated native clock and clean drain at '+hz+' FPS',t=>{
  const {rt,sent,ack}=fake(t,hz);
  rt.event(ack);
  assert.throws(()=>rt.input(Buffer.alloc(640)),/missing image/);
  for(let i=0;i<50;i++){
    if(i%(50/hz)===0){
      rt.picture(png);
      rt.event({type:'sglang.input_image.accepted'});
    }
    rt.input(Buffer.alloc(640));
    rt.event({type:'sglang.input_audio.accepted',seq:i,accepted_end_ms:(i+1)*20});
  }
  assert.deepEqual(sent.filter(x=>x.image).map(x=>x.sglang.t_ms),hz===1?[0]:[0,200,400,600,800]);
  rt.event({type:'sglang.unit.done',sglang:{media_time:{t_start_ms:0,duration_ms:1000}}});
  rt.end();
  rt.event({type:'sglang.input_audio.drained',accepted_end_ms:1000,consumed_ms:1000,discarded_ms:0,padding_ms:0});
  assert.equal(sent.at(-1).type,'session.close');
  rt.event({type:'session.closed'});
  assert.equal(rt.state,'done');
});
test('a Realtime tool call is answered once with its original call id',t=>{
  const {rt,sent,ack,emitted,calls}=fake(t,1);
  rt.event(ack);
  const event={type:'response.function_call_arguments.done',call_id:'a',name:'switch_app',arguments:'{"app":"预览"}'};
  rt.event(event);
  assert.deepEqual(calls,[['a','switch_app',{app:'预览'}]]);
  assert.ok(rt.respond('a',{ok:true}));
  assert.equal(rt.respond('a',{ok:false}),false);
  assert.equal(sent.at(-1).item.call_id,'a');
  const item={type:'function_call_output',status:'completed',call_id:'a'};
  rt.event({type:'conversation.item.added',item});
  rt.event({type:'conversation.item.done',item});
  assert.equal(emitted.at(-1)[0],'tool.applied');
  assert.throws(()=>rt.event(event),/invalid tool/);
});
test('a receipt must follow a local tool reply and cannot be consumed twice',t=>{
  const {rt,ack}=fake(t,1);
  rt.event(ack);
  rt.event({type:'response.function_call_arguments.done',call_id:'b',name:'switch_app',arguments:'{"app":"预览"}'});
  const item={type:'function_call_output',status:'completed',call_id:'b'};
  const done={type:'conversation.item.done',item};
  assert.throws(()=>rt.event(done),/unexpected result receipt/);
  assert.equal(rt.respond('b',{ok:true}),true);
  rt.event(done);
  assert.throws(()=>rt.event(done),/unexpected result receipt/);
  assert.throws(()=>rt.event({type:'conversation.item.added',item}),/unexpected result receipt/);
});
test('do not count unacknowledged images as a valid run',t=>{
  const {rt,ack}=fake(t,1);
  rt.event(ack);rt.picture(png);rt.end();
  assert.throws(()=>rt.event({type:'sglang.input_audio.drained',accepted_end_ms:0,consumed_ms:0}),/incomplete/);
});

test('allow a fresh frame after a slow app transition only with bounded catch-up',()=>{
  const prev={id:86,app:'TextEdit',skew:10}, next={id:87,app:'Calculator',skew:1052};
  checkFrame(next,prev,0,1052);
  checkFrame({id:88,app:next.app},next,12,993);
  assert.throws(()=>checkFrame({id:88,app:next.app},next,0,1053),/late/);
  assert.throws(()=>checkFrame({...next,app:prev.app},prev,0,1052),/late/);
  assert.throws(()=>checkFrame(next,prev,0,1351),/late/);
});
test('a transition never permits stale pixels or a reused capture',()=>{
  const prev={id:137,app:'Calculator',skew:56}, next={id:138,app:'TextEdit'};
  assert.throws(()=>checkFrame(next,prev,351,1001),/late/);
  assert.throws(()=>checkFrame({...next,id:137},prev,0,1001),/late/);
  assert.throws(()=>checkFrame(next,null,0,1001),/late/);
});

test('bounded recovery after a switch tolerates a second-frame spike then expires',()=>{
  let last={id:99,app:'Calculator',skew:32};
  function step(skew,age=0){
    const f={app:'TextEdit',id:last.id+1};
    last={...f,skew,limit:checkFrame(f,last,age,skew,true)};
  }
  step(878);step(1026);
  assert.equal(last.limit,1325);
  assert.throws(()=>step(1351),/late/);
  assert.throws(()=>step(500,351),/late/);
  for(let i=0;i<17;i++)step(900);
  assert.equal(last.limit,900);
  assert.throws(()=>step(901),/late/);
});
