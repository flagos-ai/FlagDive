'use strict';
// Offline only. Measure both the change in decision delay and its cost to
// the live stream. A silent decoder step is never counted as captured audio.
const fs=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {score}=require('./duet-score.cjs');
const arms=['duet-warm-other','duet-warm','duet-drain','duet-drain-other','duet-drain-stop'];
const dt=(a,b)=>Number.isFinite(a-b)?Math.round(a-b):null;

function project(arm,row){
  const result=score(row,arm);
  const all=k=>row.events.filter(e=>e.event===k);
  const [start]=all('start'),steps=all('step');
  const profile=arm.startsWith('duet-drain');
  assert.equal(start.drain,profile);
  const fields={arm,index:row.index,strict:result.strict};
  for(const step of steps){
    assert(Number.isFinite(step.latency_ms)&&step.latency_ms>=0);
    assert(Number.isFinite(step.queue_ms)&&step.queue_ms>=0);
    assert(step.latency_ms>=step.queue_ms);
  }
  if(result.strict){
    // The actor drains outstanding packets after cutoff without dispatch.
    assert(steps.length>0&&steps.length<=result.received);
    assert(steps.every((e,i)=>e.seq===i));
  }
  for(const i of [1,2]){
    const clip=all('clip')[i],end=start.ms+clip?.offset+clip?.samples/16;
    const quiet=all('quiet')[i-1],route=all('route.start')[i-1];
    const boundary=steps.find(e=>e.seq===quiet?.seq);
    const closing=steps.find(e=>e.seq===route?.seq);
    const count=boundary?.tail??0;
    if(count){
      assert(profile&&[1,2].includes(count)&&boundary.tail_ms>0);
      assert.equal(boundary.closed,1);
      assert.equal(closing,boundary);
    }
    const after=steps.find(e=>e.seq===boundary?.seq+1);
    const later=steps.find(e=>e.seq===boundary?.seq+2);
    const nominal=start.ms+400*(1+quiet?.seq);
    const detail={
      quiet:dt(quiet?.ms,end),wait:dt(nominal,quiet?.ms),
      process:dt(boundary?.ms,nominal),extra:dt(route?.ms,boundary?.ms),
      count:boundary?count:null,tail_ms:boundary?Math.round(boundary.tail_ms??0):null,
      next_queue:dt(after?.queue_ms,0),later_queue:dt(later?.queue_ms,0),
      lag:dt(route?.ms,end)
    };
    if(result.strict){
      assert(boundary&&closing&&closing.closed===1&&route.ms>=boundary.ms);
      const {quiet:q,wait,process,extra,lag}=detail;
      assert(Math.abs(q+wait+process+extra-lag)<=2);
    }
    for(const [k,v] of Object.entries(detail))fields[k+i]=v;
  }
  fields.after_cutoff=result.received-steps.length;
  fields.max_queue=steps.length?Math.round(Math.max(...steps.map(e=>e.queue_ms))):null;
  fields.max_step=steps.length?Math.round(Math.max(...steps.map(e=>e.latency_ms))):null;
  return fields;
}
if(require.main===module){
  let count=0;
  for(const arm of arms){
    const raw=fs.readFileSync(join(process.argv[2],'fl1-all-'+arm+'.log'),'utf8');
    const rows=raw.trim().split('\n').map(line=>project(arm,JSON.parse(line)));
    assert.deepEqual(rows.map(r=>r.index),[1,2,3,4,5]);
    if(!count++)console.log(Object.keys(rows[0]).join(','));
    for(const r of rows)console.log(Object.values(r).join(','));
  }
}
module.exports={project};
