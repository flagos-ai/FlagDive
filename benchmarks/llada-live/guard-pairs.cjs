'use strict';
// A missing decision has no latency. Keep it in the denominators.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {score}=require('./prefix-score.cjs');
const {alignedEndpoint}=require('./split-score.cjs');
const dir=process.argv[2];
const events=(r,k)=>r.events.filter(x=>x.event===k);
function read(arm){
  const data=fs.readFileSync(path.join(dir,'ps1-all-'+arm+'.log'),'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(data.map(r=>r.index),[1,2,3,4,5]);
  return data;
}
function compare(r,name){
  const s=score(r,'saved-'+name);
  const third=events(r,'clip')[2],held=events(r,'held.audio')[1],q=events(r,'quiet')[1];
  const next=events(r,'clip')[3];
  const on=events(r,'onset')[2],route=events(r,'route.end').find(e=>e.revision===3);
  const veto=events(r,'lane.rejected').find(e=>q&&e.seq>=q.seq);
  if(q)assert(alignedEndpoint(held,q,on));
  const decision=route||veto;
  const last=events(r,'cutoff')[0];
  const at=third&&events(r,'start')[0].ms+third.offset+third.samples/16;
  const t=e=>Number.isFinite(e?.ms-at)?Math.round(e.ms-at):null;
  const fields={strict:s.strict,fresh:s.fresh,exact:s.exact,early:s.early,
    turn:route?.intent||veto?.reason||'none',extra:decision?decision.seq-q.seq:null,
    wait_ms:t(decision),reply_ms:t(next),cutoff_ms:t(last),stop:s.stop,save_ms:s.save_ms};
  return Object.fromEntries(Object.entries(fields).map(([k,v])=>[name+'_'+k,v]));
}
const state=process.argv[3]==='state';
const left=state?'guard':'clarify',right=state?'state':'guard';
const a=read('saved-'+left),b=read('saved-'+right);
const out=a.map((r,i)=>{
  const p=b[i];
  const profile=x=>{
    const {ms,guard,distinguish,task_id,...options}=events(x,'start')[0];
    assert.equal(guard,state||x===p?true:undefined);
    assert.equal(distinguish,state&&x===p?true:undefined);
    return options;
  };
  assert.deepEqual(profile(r),profile(p));
  assert.notEqual(events(r,'start')[0].task_id,events(p,'start')[0].task_id);
  const clips=x=>events(x,'clip').map(c=>[c.sha,c.samples]);
  const n=Math.min(clips(r).length,clips(p).length);
  assert(n>=3);
  assert.deepEqual(clips(r).slice(0,n),clips(p).slice(0,n));
  return {index:r.index,shared:n,...compare(r,left),...compare(p,right)};
});
console.log(Object.keys(out[0]).join(','));
for(const r of out)console.log(Object.values(r).join(','));
