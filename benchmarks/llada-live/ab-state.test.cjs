'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Authority}=require('./ab-state.cjs');
test('a new turn cannot reuse an old decision or rewrite an unselected line',()=>{
  const s=new Authority();
  s.verified(0,1,1);
  const r=s.onset();
  assert(!s.permits(0,'type',{line:2}));
  assert(!s.permits(r,'type',{line:2}));
  assert(!s.authorize({intent:'resume'},0));
  assert(!s.authorize({intent:'revise',line:2},r));
  assert(s.authorize({intent:'revise',line:1},r));
  assert(!s.permits(r,'finish',{}));
  assert(!s.permits(r,'type',{line:2}));
  s.verified(r,1,1);
  assert(s.permits(r,'type',{line:2}));
  assert(!s.permits(r,'type',{line:1}));
});
test('pause survives acknowledgment, then explicit resume retains the open change',()=>{
  const s=new Authority();
  s.verified(0,1,1);
  assert(s.authorize({intent:'revise',line:1},s.onset()));
  assert(s.authorize({intent:'pause'},s.onset()));
  assert(!s.authorize({intent:'resume'},s.revision));
  assert(!s.authorize({intent:'ack'},s.onset()));
  assert(!s.permits(s.revision,'type',{line:1}));
  assert(s.authorize({intent:'resume'},s.onset()));
  assert(s.permits(s.revision,'type',{line:1}));
  assert(!s.permits(s.revision,'type',{line:2}));
});
test('cancellation irrevocably stops both variants, only B sends verified counts',()=>{
  const s=new Authority();
  assert.equal(s.receipt('A','saved'),'saved');
  s.verified(0,1,1);
  assert.match(s.receipt('B','saved'),/rows=1/);
  assert(s.authorize({intent:'cancel'},s.onset()));
  assert(!s.permits(s.revision,'type',{line:2}));
  assert(!s.authorize({intent:'resume'},s.revision));
  assert.throws(()=>s.onset());
});

test('an active software packet notifies the stimulus source before its next read',async t=>{
  const {Realtime}=require('../../FlagDive/solo/realtime.cjs');
  const {run}=require('./ab-turns.cjs');
  const sounds=[],edges=[];
  const source={
    packet:()=>sounds.push('active'),
    read:playing=>{
      if(playing)sounds.push('read-while-playing');
      return {chunk:Buffer.alloc(640)};
    }
  };
  // Local fake transport only. Tests actual actor event wiring without a
  // network, playback device, microphone, desktop or model.
  t.mock.method(Realtime.prototype,'connect',function(){
    this.localPackets=0;
    this.receipts=true;
    this.emit('ready',{});
    this.onAudio(Buffer.alloc(480*2*3).toString('base64'));
  });
  t.mock.method(Realtime.prototype,'picture',()=>{});
  t.mock.method(Realtime.prototype,'input',function(){
    if(++this.localPackets>=4)this.onClose({errors:0});
  });
  await run({arm:'A',source,desk:{frame:()=>({wall:Date.now()})},runtime:null,
    note:(name,data)=>{if(name==='sink')edges.push(data.active)}});
  assert.deepEqual(sounds,['active','read-while-playing','read-while-playing','read-while-playing']);
  assert.deepEqual(edges,[true,false]);
});

test('a verified correction cannot clear an interrupted append or reopen an old write',()=>{
  const s=new Authority();
  s.verified(0,1,1);
  s.verified(0,2,2);
  s.verified(0,3,3);
  const rev=s.onset();
  s.interruptedAppend({line:4,text:'must be forgotten'},rev);
  assert(s.unfinished);
  assert(!s.permits(rev,'type',{line:4}));
  assert(!s.receipt('L','stale').includes('forgotten'));
  assert(s.authorize({intent:'revise',line:3},rev));
  s.verified(rev,3,3);
  assert(!s.permits(rev,'finish',{}));
  assert(s.receipt('L','incomplete').includes('unverified_line=4'));
  assert(!s.permits(0,'type',{line:4}));
  assert(s.permits(rev,'type',{line:4}));
  s.verified(rev,4,4);
  assert(s.permits(rev,'finish',{}));
  assert(!s.unfinished);
});
test('an arbitrary proposal cannot invent a missing step and cancellation dominates',()=>{
  const s=new Authority();
  s.verified(0,1,1);
  const rev=s.onset();
  for(const line of ['2',0,1,90,999])s.interruptedAppend({line},rev);
  s.interruptedAppend({line:2},rev-1);
  assert(!s.unfinished);
  s.interruptedAppend({line:2},rev);
  assert(s.authorize({intent:'cancel'},rev));
  assert(!s.permits(rev,'finish',{}));
  assert(!s.permits(rev,'type',{line:2}));
});

test('a locally quiet but media-early next line also vetoes a later finish',async t=>{
  const {Realtime}=require('../../FlagDive/solo/realtime.cjs');
  const {run}=require('./ab-turns.cjs');
  const {hash,tools}=require('./row-device.cjs');
  const {createRuntime}=await import('../../FlagDive/pi/runtime.mjs');
  const {inlineTools,observe}=require('./ab-state.cjs');
  let text='',frame=0,tick=0;
  const records=[];
  const note=(event,fields)=>records.push({event,...fields});
  const runtime=createRuntime({plugins:[{id:'test',label:'editor',tools:()=>inlineTools([...tools,observe])}],note});
  const desk={frame:()=>({frame:++frame,wall:Date.now()}),issue:async(name,args)=>{
    if(name==='type')text=args.text;
    return {app:'editor',hash:hash(text),status:name==='type'?'saved':'observed'};
  }};
  const source={read(){
    tick++;
    return {chunk:Buffer.alloc(640,[1,2,30,31].includes(tick)?48:0)};
  },verified(){}};
  t.mock.method(Realtime.prototype,'connect',function(){
    this.receipts=true;this.units=0;this.emit('ready',{});
  });
  t.mock.method(Realtime.prototype,'picture',()=>{});
  t.mock.method(Realtime.prototype,'respond',()=>true);
  t.mock.method(Realtime.prototype,'input',function(){
    if(tick===23)this.onCall('first','type',{line:1,text:'initial'});
    if(tick===52)this.onCall('early','type',{line:2,text:'discarded'});
    if(tick===57){this.units=2;this.onCall('changed','type',{line:1,text:'updated',revise_at:1})}
    if(tick===62)this.onCall('end','finish',{});
    if(tick===64)this.onClose({errors:0});
  });
  await run({arm:'L',source,desk,runtime,note});
  assert.equal(text,'updated');
  assert.deepEqual(records.filter(e=>e.event==='refused').map(e=>[e.id,e.reason]),
    [['early','early'],['end','outstanding']]);
  assert.deepEqual(records.filter(e=>e.event==='submitted').map(e=>e.id),['first','changed']);
});
