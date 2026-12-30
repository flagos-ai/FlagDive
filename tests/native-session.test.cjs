'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {PassThrough}=require('node:stream');
const {EventEmitter}=require('node:events');
const {nativeSession}=require('../FlagDive/plugins/computer/native-session.cjs');

function setup(timeout){
  const children=[];
  const connection=nativeSession('/lab',{timeout,launch(_,args){
    assert.deepEqual(args,['/lab','--session']);
    const c=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),
      kill(){this.dead=true}});
    children.push(c);
    return c;
  }});
  return {connection,children,send:(signal=new AbortController().signal)=>connection.invoke('/lab',{action:'observe'},signal)};
}
test('one task uses a single helper and reads fragmented replies without overlapping actions',async()=>{
  const {connection,children,send}=setup();
  const first=send();const c=children[0];
  await assert.rejects(send(),/unavailable/);
  c.stdout.write('{"ok":');c.stdout.write('true}\n');
  assert.deepEqual(await first,{ok:true});
  const second=send();c.stdout.write('{"ok":false,"error":"busy"}\n');
  await assert.rejects(second,/AX busy/);
  assert.equal(children.length,1);
  connection.close();assert.ok(c.dead);
  await assert.rejects(send(),/unavailable/);
});
test('abort or timeout retires the helper and delayed data cannot satisfy the next request',async()=>{
  for(const timeout of [false,true]){
    const {connection,children,send}=setup(timeout?25:1000);
    const ac=new AbortController();
    const first=send(ac.signal);
    if(!timeout)ac.abort();
    await assert.rejects(first,timeout?/timeout/:/abort/i);
    assert.ok(children[0].dead);
    assert.equal(children.length,1);
    const next=send();
    children[0].stdout.write('{"ok":true,"late":true}\n');
    children[1].stdout.write('{"ok":true}\n');
    assert.deepEqual(await next,{ok:true});
    connection.close();
  }
});
