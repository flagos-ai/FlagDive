'use strict';
// Offline audit. The two probes reuse 68 distinct Live labels, not 200
// independent inferences. No caller receives a ticket from this process.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {pair,prompts,score}=require('./phase-audit.cjs');
const {digest}=require('./phase-route.cjs');
const {verify}=require('./route-proof.cjs');
const read=file=>fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
const rows=pair(read(process.argv[2])),goals=prompts(rows),ids=new Set();
const quantile=(v,p)=>v.slice().sort((a,b)=>a-b)[Math.ceil(v.length*p)-1];
assert.equal(goals.length,68);
console.log('mode,unique,closed,errors,p50_ms,p95_ms,assent,mute,pause,cancel,revise,wrong_grant');
for(const [f,separate] of [[process.argv[3],false],[process.argv[4],true]]){
  const results=read(f);
  const expanded=score(rows,results,true);
  const times=[];
  for(const [i,r] of results.entries()){
    assert.equal(r.hash,digest(goals[i]));
    if(r.error){assert.equal(r.error,'Expected one closed tool call');continue}
    assert.equal(r.separate,separate);
    assert(!ids.has(r.id));ids.add(r.id);
    assert.equal(verify(goals[i],{intent:r.proposed,voice:r.voice,work:r.work},true),r.intent);
    assert(Number.isFinite(r.ms)&&r.ms>=0);
    times.push(r.ms);
  }
  const outcomes=['backchannel','interrupt','pause','cancel','revise'].map(task=>{
    const trials=expanded.filter(r=>r.task===task);
    assert.equal(trials.length,40);
    return trials.filter(r=>r.strict).length;
  });
  console.log([separate?'separate':'change-first',results.length,times.length,results.length-times.length,
    quantile(times,.5),quantile(times,.95),...outcomes,expanded.filter(r=>r.wrongGrant).length].join(','));
}
