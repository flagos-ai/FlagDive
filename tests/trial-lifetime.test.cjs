'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {withTrialCleanup}=require('../scripts/trial-lifetime.cjs');

for(const reason of ['SIGTERM','SIGINT','stop','setup error','normal']){
  test('one teardown on '+reason,async()=>{
    const host=new EventEmitter();
    let opened=false,closed=0;
    const done=withTrialCleanup(async signal=>{
      opened=true;
      if(reason==='setup error')throw Error(reason);
      if(reason==='normal')return;
      host.emit(reason);
      host.emit(reason);
      assert.equal(signal.aborted,true);
    },()=>{closed++},()=>reason==='stop',host);
    if(reason==='normal')await done;
    else await assert.rejects(done,reason==='setup error'?/setup error/:{name:'AbortError'});
    assert.equal(opened,reason!=='stop');
    assert.equal(closed,1);
    assert.deepEqual(host.eventNames(),[]);
  });
}
test('failed ownership check stops the batch even when setup failed',async()=>{
  const host=new EventEmitter();
  await assert.rejects(withTrialCleanup(()=>{throw Error('setup')},
    ()=>{throw Error('ownership')},()=>false,host),/ownership/);
  assert.deepEqual(host.eventNames(),[]);
});
