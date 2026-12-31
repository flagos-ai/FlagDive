'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {material,reconcile}=require('../bench/reconcile/fixture.cjs');
const source='单号,订单金额\n711,52\n582,30\n693,22\n492,36\n235,90';
const base='单号,实收金额\n711,47\n235,90\n693,22\n492,36\n582,77';
test('reconcile by key, respect correction and use paid amount in numeric ID order',()=>{
  assert.equal(reconcile(source,base+'\n更正：711,52'),'582,77');
  assert.equal(reconcile(source,base+'\n更正：492,92'),'492,92,582,77,711,47');
});
test('reject incomplete, duplicate and foreign rows',()=>{
  const ledger=base+'\n更正：711,52';
  for(const row of [base,ledger.replace('711','235'),ledger+'\n更正：235,63',base+'\n更正：315,61'])
    assert.throws(()=>reconcile(source,row));
  assert.throws(()=>reconcile(source.replace('711,52\n',''),ledger));
});
test('random fixtures always require a meaningful amendment and fit the live observation budget',()=>{
  for(let n=0;n<100;n++){
    const {source,ledger}=material();
    const [table,amend]=ledger.split('\n更正：');
    assert.ok(!table.includes(amend)&&source.length<128&&ledger.length<128);
    const result=reconcile(source,ledger);
    assert.ok([2,6].includes(result.split(',').length));
    assert.ok(result.length<64);
  }
});

test('matched runs accept only the two raw input tables',()=>{
  const pair=material();
  assert.deepEqual(material(JSON.parse(JSON.stringify(pair))),pair);
  for(const bad of [null,{}, {...pair,output:'past answer'}, {...pair,ledger:pair.ledger+'</pre>'},
    {...pair,source:pair.source.slice(1)}, {...pair,ledger:pair.ledger.split('\n更正')[0]}])
    assert.throws(()=>material(bad),/Invalid paired/);
});

for(const mode of ['timeout','twice','changed','cancelled','permission']){
  test('native terminal snapshot recovery: '+mode,async()=>{
    const {localFrames}=require('../bench/reconcile/report.cjs');
    let reads=0,attempts=0;
    const notes=[];
    const driver={app:'Keynote',
      async check(){return {window_id:++reads===2&&mode==='changed'?2:1}},
      async snapshot(){
        if(++attempts===1||mode==='twice')
          throw Object.assign(Error('read'),{code:mode==='permission'?'denied':'SNAPSHOT_TIMEOUT'});
      }};
    localFrames(driver,()=>{if(attempts&&mode==='cancelled')throw Error('cancel')},k=>notes.push(k));
    if(mode==='timeout'){
      await driver.check();
      assert.equal(driver.mark().id,1);
      assert.deepEqual(notes,['snapshot.retry']);
    }else{
      await assert.rejects(driver.check());
      assert.equal(driver.mark(),undefined);
    }
    assert.equal(attempts,['timeout','twice'].includes(mode)?2:1);
  });
}
