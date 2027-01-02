'use strict';
// Offline only. Pair by the immutable PCM and actor profile, never by
// similarity of outcomes. Compare stop latency separately from save latency.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {score}=require('./prefix-score.cjs');
const {hash}=require('./row-device.cjs');
const arms=['saved-serial','saved-parallel','saved-late','saved-stop','saved-lead'];
const one=(r,k)=>r.events.filter(e=>e.event===k);
function pair(arm,a,b){
  assert.equal(a.index,b.index);
  assert.equal(a.task,b.task);
  const settings=r=>{
    const [{task_id,ms,...profile}]=one(r,'start');
    assert(task_id);
    return profile;
  };
  const clips=r=>one(r,'clip').map(({sha,samples})=>({sha,samples}));
  assert.deepEqual(settings(a),settings(b));
  assert.deepEqual(clips(a),clips(b));
  const labels=r=>one(r,'classification').map(e=>hash(e.label));
  const goal=r=>one(r,'candidate').map(e=>hash(e.goal));
  const before=score(a,arm),after=score(b,arm);
  const result={arm,index:a.index,clips:clips(a).length,goal_match:goal(a).join()===goal(b).join(),
    control_match:labels(a).join()===labels(b).join(),document_match:a.document===b.document};
  for(const [name,row] of [['default',before],['off',after]]){
    for(const k of ['first','strict','retries','prepared','joined','miss','active','stop'])
      result[name+'_'+k]=row[k];
  }
  for(const k of ['first_save_ms','block_ms','pause_ms','route_ms','issue_ms','save_ms','final_ms']){
    const x=before[k],y=after[k];
    result['default_'+k]=x;
    result['off_'+k]=y;
    result['delta_'+k]=before.strict&&after.strict&&Number.isFinite(x)&&Number.isFinite(y)?y-x:null;
  }
  return result;
}
if(require.main===module){
  const data=[],ids=new Set();
  for(const arm of arms){
    const [a,b]=process.argv.slice(2,4).map(dir=>{
      const r=fs.readFileSync(path.join(dir,'ps1-all-'+arm+'.log'),'utf8').trim().split('\n').map(JSON.parse);
      assert.equal(r.map(x=>x.index).join(),'1,2,3,4,5');
      for(const trial of r){
        const id=one(trial,'start')[0].task_id;
        assert(id&&!ids.has(id));
        ids.add(id);
      }
      return r;
    });
    data.push(...a.map((trial,i)=>pair(arm,trial,b[i])));
  }
  console.log(Object.keys(data[0]).join(','));
  for(const row of data)console.log(Object.values(row).join(','));
}
module.exports={pair};
