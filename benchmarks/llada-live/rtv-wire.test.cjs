'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {RealtimeWire} = require('./rtv-wire.cjs');
const session = 'c'.repeat(32);
const call = {name:'ask_backend', arguments:{task:'检查桌面'}};
const chunk = (seq, start=seq) => ({kind:'chunk', seq, ids:[session+':'+start+':3'], goals:[call]});
const identity = {task_id:'t', revision:1};
const ready = {view:()=>({...identity, status:'complete', verified:true, closed:true})};

test('native closed calls only, never spoken content or unsupported tools', () => {
  const wire = new RealtimeWire(session);
  assert.equal(wire.receive({kind:'chunk',seq:0,text:JSON.stringify(call)}), null);
  assert.equal(wire.receive({...chunk(1),kind:'invalid'}), null);
  wire.invalidate(1);
  assert.equal(wire.receive({...chunk(1),goals:[{...call,name:'set_dnd'}]}), null);
  assert.equal(wire.receive({...chunk(2),goals:[{...call,arguments:{task:'a',extra:'b'}}]}), null);
  assert.equal(wire.receive({...chunk(3),ids:['d'.repeat(32)+':3:0']}), null);
  assert.equal(wire.receive({...chunk(4),goals:[call,call]}), null);
  const request = wire.receive(chunk(7,5));
  assert.deepEqual(request.goals,['检查桌面']);
  assert.equal(wire.receive(chunk(8,5)), null);
  assert.equal(wire.receive(chunk(6)), null);
  assert.equal(wire.receive(chunk(9,10)),null);
});

test('late chunks from an interrupted delegate cannot start a new task', () => {
  const wire = new RealtimeWire(session);
  assert.equal(wire.receive({...chunk(1),interrupt:true}),null);
  assert.equal(wire.receive(chunk(2,1)),null);
  wire.invalidate(3);
  const first = wire.receive(chunk(3));
  wire.invalidate(4);
  assert.throws(()=>wire.bind(first,identity),/Stale/);
  assert.throws(()=>wire.invalidate(3),/boundary/);
  const second = wire.receive(chunk(5,4));
  const ack = wire.bind(second,identity);
  wire.receive({...chunk(6),goals:[{...call,arguments:{task:"另一个任务"}}]});
  assert.equal(ack(ready),null);
});

test('only an independently verified current task gets one matching backend reply', () => {
  const wire = new RealtimeWire(session);
  const req = wire.receive(chunk(0));
  const ack = wire.bind(req,identity);
  for (const change of [{task_id:'other'},{revision:2},{held:true},{verified:false},
                         {closed:false},{muted:true},{status:'paused'}])
    assert.equal(ack({view:()=>({...ready.view(), ...change})}), null);
  assert.equal(ack(ready).reply_to,req.id);
  assert.equal(ack(ready),null);
});

test('raw Talker packets stay fenced across handoff, interrupt and verification', () => {
  const wire = new RealtimeWire(session,{allowPreamble:true});
  wire.receive({kind:'chunk',seq:0,ids:[],goals:[]});
  assert.equal(wire.allowPacket,true);
  const req = wire.receive(chunk(1));
  assert.equal(wire.allowPacket,false);
  const ack = wire.bind(req,identity);
  assert.equal(ack(ready).reply_to,req.id);
  assert.equal(wire.allowPacket,false);
  wire.receive({...chunk(2),interrupt:true});
  assert.equal(wire.allowPacket,false);
  const unsupported = new RealtimeWire(session);
  unsupported.receive({...chunk(1),goals:[{name:'set_dnd'}]});
  assert.equal(unsupported.allowPacket,false);
});

test('a conflicting later handoff retires the previous confirmation', () => {
  const wire = new RealtimeWire(session);
  const ack = wire.bind(wire.receive(chunk(0)),identity);
  wire.receive({...chunk(1),goals:[{name:'unknown'}]});
  assert.equal(ack(ready),null);
});

test('a repeated call with a new native id cannot repeat a desktop action', () => {
  const wire = new RealtimeWire(session);
  const request = wire.receive(chunk(23));
  const ack = wire.bind(request,identity);
  assert.equal(wire.receive(chunk(37)),null);
  assert.equal(ack(ready).reply_to,request.id);
  wire.invalidate(38);
  assert.equal(wire.receive(chunk(38,37)),null);
  assert.ok(wire.receive(chunk(39)));
});

test('desktop defaults to verified-only speech before any delegate is visible', () => {
  const wire = new RealtimeWire(session);
  wire.receive({kind:'chunk',seq:0,ids:[],goals:[],text:'tool name'});
  assert.equal(wire.allowPacket,false);
  assert.ok(wire.receive(chunk(1)));
  assert.equal(wire.allowPacket,false);
});
