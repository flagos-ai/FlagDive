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

for(const mode of ['pinned','changed','pid','cancelled']){
  test('a native observation is scoped to one pinned presentation: '+mode,async()=>{
    const {nativeWindow}=require('../bench/reconcile/report.cjs');
    let cancelled=false;
    const driver={app:'Keynote',windowId:13,windowPid:14,
      async check(){
        cancelled=mode==='cancelled';
        return {window_id:mode==='changed'?42:13,pid:mode==='pid'?99:14};
      }};
    nativeWindow(driver,()=>{if(cancelled)throw Error('cancel')},()=>{});
    if(mode==='pinned'){
      await driver.check();
      assert.equal(driver.mark().source,'AX+SCWindow');
      assert.equal(driver.mark().id,13);
    }else{
      await assert.rejects(driver.check());
      assert.equal(driver.mark(),undefined);
    }
  });
}
