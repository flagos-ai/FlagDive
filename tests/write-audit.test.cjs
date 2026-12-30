'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {observePersistence}=require('../scripts/write-audit.cjs');

test('early readback and late controller stop use one write clock',async()=>{
  for(const start of [4500,16000]){
    let time=start;
    const result=await observePersistence({posted:1000,clock:()=>time,
      read:()=>time>=7000,wait:async ms=>{time+=ms}});
    assert.deepEqual(result,{posted:1000,exactAt:Math.max(7000,start)});
  }
});
test('cancelled, absent and late writes never pass',async()=>{
  const ac=new AbortController();
  let time=20040,reads=0;
  const opts={clock:()=>time,read:()=>{reads++;return false},wait:async ms=>{time+=ms}};
  assert.equal(await observePersistence(opts),undefined);
  assert.equal((await observePersistence({...opts,posted:0})).exactAt,null);
  assert.equal(reads,0);
  time=19980;
  assert.equal((await observePersistence({...opts,posted:0})).exactAt,null);
  assert.equal(time,20000);
  assert.equal(reads,2);
  assert.equal((await observePersistence({...opts,posted:0,signal:ac.signal,
    read:()=>{ac.abort();return true}})).exactAt,null);
});
