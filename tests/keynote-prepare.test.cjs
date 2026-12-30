'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Keynote}=require('../FlagDive/plugins/keynote/keynote.cjs');

// Only the native boundary is stubbed. No GUI, document or process is created.
function fixture(...samples){
  const controller=new AbortController();
  const events=[],calls=[];
  const k=new Keynote('fixtures/unused-keynote-prepare',(type,data)=>events.push({type,...data}),controller.signal);
  k.send=async verb=>{calls.push(verb);return ['new-doc','blank']};
  k.expand=async()=>{calls.push('expand')};
  k.check=async timeout=>{
    calls.push('inspect');
    assert.ok(timeout>0&&timeout<=4000);
    assert.ok(samples.length,'unexpected probe');
    const sample=samples.shift();
    if(typeof sample==='string')throw Error(sample);
    if(typeof sample==='function')sample(controller);
    return {window_id:33,pid:12,width:1400,height:900,fullscreen:true,...sample};
  };
  return {k,events,calls,controller};
}

test('a windowed presentation requires no fullscreen command or second probe',async()=>{
  const {k,calls}=fixture({fullscreen:false});
  const w=await k.prepare(false);
  assert.equal(w.window_id,k.windowId);
  assert.equal(w.app,'com.apple.Keynote');
  assert.deepEqual(calls,['prepare','inspect']);
});

test('consume two stable fullscreen observations after transient geometry changes',async()=>{
  const {k,calls,events}=fixture({fullscreen:false},{width:1000},{},'changed','ambiguous',{},{});
  const w=await k.prepare(true);
  assert.equal(w.window_id,k.windowId);
  assert.equal(w.pid,k.windowPid);
  assert.equal(w.fullscreen,true);
  assert.deepEqual(calls,['prepare','expand',...Array(7).fill('inspect')]);
  assert.equal(events.at(-1).type,'keynote.ready');
  assert.equal(events.at(-1).probes,7);
});

test('a failed fullscreen write is never retried',async()=>{
  const {k,calls}=fixture({});
  k.expand=async()=>{calls.push('expand');throw Error('changed')};
  await assert.rejects(k.prepare(true),/changed/);
  assert.deepEqual(calls,['prepare','expand']);
});

test('foreground, document and access errors abort without another probe',async()=>{
  for(const status of ['locked','permission','wrongDocument','foreignWindow','notFocused']){
    const {k,calls}=fixture(status,{},{});
    await assert.rejects(k.prepare(true),{message:status});
    assert.deepEqual(calls,['prepare','expand','inspect']);
  }
});

test('a temporary Space window cannot be bound, and a process change always aborts',async()=>{
  const {k,events}=fixture({window_id:44},{},{});
  assert.equal((await k.prepare(true)).window_id,33);
  assert.equal(events.at(-1).probes,3);
  const other=fixture({},{pid:13});
  await assert.rejects(other.k.prepare(true),/window changed/);
  assert.equal(other.k.windowId,undefined);
});

test('cancellation and the deadline invalidate even an otherwise valid final probe',async t=>{
  const cancel=fixture({},controller=>controller.abort());
  await assert.rejects(cancel.k.prepare(true),{name:'AbortError'});
  assert.equal(cancel.k.windowId,undefined);
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const late=fixture({},()=>{now=7000});
  await assert.rejects(late.k.prepare(true),/deadline/);
  assert.equal(late.k.windowId,undefined);
});
