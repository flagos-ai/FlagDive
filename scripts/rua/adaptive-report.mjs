// Aggregate complete matched batches only. Failed requests remain in the denominator.
import assert from 'node:assert/strict';
import {scenarios} from './adaptive.mjs';

function times(values){
  if(!values.length)return null;
  const sorted=values.slice().sort((a,b)=>a-b);
  const n=sorted.length;
  return {n,p50:(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2,p95:sorted[Math.ceil(n*.95)-1]};
}

export function report(records){
  const matrix=scenarios();
  assert.equal(records.length,matrix.length*5);
  for(const [i,{seed,color,experiment,delay}] of matrix.entries()){
    const batch=records.slice(i*5,i*5+5);
    for(const [j,r] of batch.entries()){
      assert.deepEqual([r.seed,r.color,r.experiment,r.arm],[seed,color,experiment,'ABCDE'[j]]);
      assert.match(r.image,/^[a-f0-9]{64}$/);
      assert.equal(r.image,batch[0].image);
      if(j>0)assert.deepEqual(r.raw,batch[1].raw);
      assert(Number.isFinite(r.wall_ms)&&r.wall_ms>=0);
      if(!r.raw)assert(!r.success&&!r.crops.length&&r.first_ms===undefined);
      if(r.first_ms!==undefined){
        assert(Number.isInteger(r.received_ms)&&r.received_ms>=0);
        assert(r.first_ms>=r.received_ms+delay-10);
      }
      assert.equal(typeof r.success,'boolean');
      if(r.success){
        assert(r.lift&&r.retained&&r.settled==='A'&&r.picked===color&&!r.error);
      }else assert(r.error);
    }
  }
  return Array.from('ABCDE',arm=>{
    const rows=records.filter(r=>r.arm===arm);
    const passed=rows.filter(r=>r.success);
    const failures={};
    for(const r of rows){
      if(r.success)continue;
      const reason=r.error==='Effect not verified'?
        (r.lift?'retention or settlement':'no target lift'):r.error;
      failures[reason]=(failures[reason]??0)+1;
    }
    return {arm,success:passed.length,attempts:rows.length,
      byExperiment:Object.fromEntries(['E1','E2','E5'].map(e=>[e,passed.filter(r=>r.experiment===e).length])),
      wrongLift:rows.filter(r=>r.picked&&r.picked!==r.color).length,failures,
      first_ms:times(rows.map(r=>r.first_ms).filter(Number.isFinite)),
      delivered_ms:times(passed.map(r=>r.wall_ms))};
  });
}
