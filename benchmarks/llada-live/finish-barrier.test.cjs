'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {canFinish}=require('./finish-barrier.cjs');
function setup(){
  const ctl=new AbortController(),write={revision:2,id:'bound'};
  let now=0;
  const x={write,signal:ctl.signal,revision:2,active:()=>true,
    applied:id=>id==='bound'&&now>=30,frame:async()=>{},clock:()=>now,
    wait:async()=>{now+=10;if(now===10)write.saved=true;if(now===20)write.settled=true},
    budget:50};
  return {x,ctl};
}
test('a finish can follow only a settled write with matching applied receipt and fresh frame',async()=>{
  const {x}=setup();
  let frame;
  x.frame=async()=>{frame=x.clock()};
  assert(await canFinish(x));
  assert.equal(frame,30);
});
test('no cross-revision finish on unknown receipt, old frame, owner change, cancellation or deadline',async()=>{
  for(const change of [
    x=>x.revision++, x=>x.write.id='other', x=>x.write.failed=true,
    x=>x.frame=async()=>{throw Error('stale')}, x=>x.active=()=>false,
    x=>x.budget=15, (x,ctl)=>x.frame=async()=>ctl.abort(),
    x=>x.frame=async()=>{x.applied=()=>false;x.active=()=>false;x.signal.throwIfAborted();throw Error('lost')},
    x=>x.wait=async()=>{x.write.failed=true}
  ]){
    const {x,ctl}=setup();
    change(x,ctl);
    assert.equal(await canFinish(x),false);
  }
});
