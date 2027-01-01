'use strict';
// Match stimuli up to the earlier stop. A missing follow-up stays missing.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {score}=require('./prefix-score.cjs');
const seen=new Set();
function pair(a,b,arm){
  const all=(r,k)=>r.events.filter(x=>x.event===k);
  const options=r=>{
    const starts=all(r,'start');
    assert.equal(starts.length,1);
    const {task_id,ms,reread,...profile}=starts[0];
    assert(task_id&&!seen.has(task_id));
    seen.add(task_id);
    assert.equal(reread,r===a?undefined:true);
    return profile;
  };
  assert.equal(a.index,b.index);
  assert.equal(a.task,b.task);
  assert.deepEqual(options(a),options(b));
  const clips=r=>all(r,'clip').map(({sha,samples})=>({sha,samples}));
  const n=Math.min(clips(a).length,clips(b).length);
  assert(n>1);
  assert.deepEqual(clips(a).slice(0,n),clips(b).slice(0,n));
  const before=score(a,arm),after=score(b,arm);
  const result={arm,index:a.index,shared:n};
  for(const [label,x] of [['before',before],['after',after]]){
    const steps=all(x===before?a:b,'step');
    if(!steps.length||!steps.every((s,i)=>s.seq===i&&Number.isFinite(s.queue_ms)&&s.queue_ms>=0)){
      throw Error('Missing service queue telemetry');
    }
    result[label+'_max_queue_ms']=Math.round(Math.max(...steps.map(e=>e.queue_ms)));
    for(const k of ['first','strict','exact','offered','writes','save_ms','final_ms']){
      result[label+'_'+k]=x[k];
    }
  }
  for(const k of ['rereads','causes','statuses','reread_ms'])result[k]=after[k];
  // Timings for steps AFTER a reread. A rejected response can end the
  // observation window immediately, so missing callbacks are left blank.
  const reads=all(b,'control.reread'),steps=all(b,'step');
  const later=steps.filter(x=>reads.some(r=>x.seq>r.seq));
  result.peak_after_read_ms=later.length?Math.round(Math.max(...later.map(x=>x.queue_ms))):null;
  result.read_turns=reads.map(r=>r.turn).join('/');
  for(const k of ['save_ms','final_ms']){
    result['delta_'+k]=before.strict&&after.strict&&[before[k],after[k]].every(Number.isFinite)?
      after[k]-before[k]:null;
  }
  return result;
}
const data=[];
for(const arm of process.argv[4]==='speaker'?['saved-speaker']:
                   ['saved-variant','saved-aside','saved-stop','saved-serial']){
  const [a,b]=process.argv.slice(2,4).map(dir=>{
    const rows=fs.readFileSync(path.join(dir,'ps1-all-'+arm+'.log'),'utf8').trim().split('\n').map(JSON.parse);
    assert.deepEqual(rows.map(x=>x.index),[1,2,3,4,5]);
    return rows;
  });
  data.push(...a.map((r,i)=>pair(r,b[i],arm)));
}
console.log(Object.keys(data[0]).join(','));
for(const row of data)console.log(Object.values(row).join(','));
