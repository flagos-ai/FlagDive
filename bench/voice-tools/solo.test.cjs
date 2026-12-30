'use strict';
// Only simulated packets, a stub client and test files. No desktop actions.
const test = require('node:test');
const assert = require('node:assert/strict');
const {Duplex, WebSocket} = require('../../FlagDive/duplex.cjs');
const {Actions, definitions, parseKeys, normalizeApp} = require('../../FlagDive/solo/tools.cjs');

function wire(t, options={}) {
  const sent=[], emitted=[], calls=[];
  const d=new Duplex({mode:'omni', tools:definitions(false),
    emit:(...args)=>emitted.push(args), onCall:(...args)=>calls.push(args),
    onClose:()=>{}, ...options});
  d.state='ready';
  d.ws={readyState:WebSocket.OPEN, bufferedAmount:0, terminate(){},
    send(value,options,cb){sent.push(value);cb?.()}};
  t.after(()=>d.close());
  return {d,sent,emitted,calls};
}

test('one RGB8 frame per 16000 samples, with network-order header',t=>{
  const {d,sent}=wire(t);
  const rgb=Buffer.alloc(6*4*3,13), pcm=Buffer.alloc(640);
  assert.throws(()=>d.input(pcm), /missing video/);
  assert.throws(()=>d.picture(rgb,6,5), /RGB8/);
  d.picture(rgb,6,4);
  assert.throws(()=>d.picture(rgb,6,4), /timing/);
  for(let i=0;i<50;i++)assert.ok(d.input(pcm));
  assert.throws(()=>d.input(pcm), /missing video/);
  d.picture(rgb,6,4);
  const next=sent.at(-1);
  assert.equal(next.toString('ascii',0,4),'RGB8');
  assert.equal(next.readBigUInt64BE(4),16000n);
  assert.equal(next.readUInt16BE(12),6);
  assert.equal(next.readUInt16BE(14),4);
  assert.deepEqual(next.subarray(16),rgb);
  assert.equal(d.frames,2);
});

test('stalled sender stops and only fresh visual units count',t=>{
  const {d}=wire(t);
  d.ws.bufferedAmount=100000;
  assert.throws(()=>d.picture(Buffer.alloc(12),2,2),/drained/);
  for(const data of [{},{miss:true},{stale:true},{visual_grid:[0,9]}])
    d.event({type:'unit',listen:true,visual_grid:[7,9],...data});
  assert.deepEqual([d.frames,d.units,d.visual,d.stale,d.misses],[0,4,1,1,1]);
});

test('solo registers only three actions and echoes the actual submitted name once',t=>{
  const {d,sent,calls}=wire(t);
  assert.deepEqual(d.schema.map(x=>x.name),['switch_app','calculator_keys','save_text']);
  const args={app:'计算器'};
  d.event({type:'tool_call',name:'switch_app',id:'1',arguments:args});
  assert.deepEqual(calls,[['1','switch_app',args]]);
  assert.ok(d.respond('1',{ok:true}));
  assert.equal(d.respond('1',{ok:true}),false);
  assert.deepEqual(JSON.parse(sent[0]),{type:'tool_result',id:'1',name:'switch_app',result:{ok:true}});
  d.event({type:'tool_call',name:'delegate_task',id:'2',arguments:{message:'test'}});
  assert.equal(d.state,'closed');
  assert.equal(calls.length,1);
});

test('existing voice mode still uses an audio-only packet and delegate signature',t=>{
  const {d,sent,calls}=wire(t,{mode:'audio',tools:true});
  assert.throws(()=>d.picture(Buffer.alloc(12),2,2),/timing/);
  assert.ok(d.input(Buffer.alloc(640)));
  assert.equal(sent[0].length,648);
  d.event({type:'tool_call',id:'a',name:'delegate_task',arguments:{message:'test'}});
  assert.deepEqual(calls,[['a','test']]);
});

test('an omni session with unspecified tools never enables delegation',t=>{
  const {d}=wire(t,{tools:undefined});
  assert.deepEqual(d.schema,[]);
});

test('the observed texteditor spelling still resolves only to the guarded TextEdit app',async()=>{
  const calls=[];
  const driver={
    check(){},count:0,remember:true,
    focus:async (app,wait)=>{calls.push([app,wait]);return {ok:true,app}}
  };
  const objective='切回文本编辑应用保存计算结果';
  const result=await Actions.prototype.call.call(driver,'switch_app',{app:'texteditor',objective});
  assert.deepEqual(calls,[['TextEdit',true]]);
  assert.deepEqual(result,{ok:true,app:'TextEdit',objective});
  assert.equal(normalizeApp('/tmp/texteditor'),undefined);
});

test('calculator clear maps to its button, malformed keystrokes never become actions',()=>{
  assert.deepEqual(parseKeys('AC １２ × 34 ='),['clear','1','2','shift+8','3','4','return']);
  for(const s of ['','cmd+s','C1*2=cmd','1+2','1-2=3','1+2+3='])assert.equal(parseKeys(s),null);
  assert.equal(normalizeApp('预览'),'Preview');
  assert.equal(normalizeApp('终端'),undefined);
  assert.deepEqual(definitions(true)[0].parameters.required,['app','objective']);
  assert.deepEqual(definitions(false)[0].parameters.required,['app']);
});
test('save fails closed before reading the source, before speech ends, or for unsafe text',async()=>{
  let context={allowed:['TextEdit','Preview'],canWrite:()=>true};
  const save=text=>Actions.prototype.save.call(context,text);
  assert.equal((await save('123')).ok,false);
  context.seenSource=true;
  context.canWrite=()=>false;
  assert.equal((await save('123')).ok,false);
  context.canWrite=()=>true;
  for(const text of ['','a\nb','a\tb','a'.repeat(65)])assert.equal((await save(text)).ok,false);
  context.allowed=['Calculator','TextEdit'];
  assert.equal((await save('123')).ok,false);
});
