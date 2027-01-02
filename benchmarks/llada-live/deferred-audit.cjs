'use strict';
// Fault injection against independently verified resume successes only.
const {score}=require('./deferred-score.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
let passed=0,rejected=0;
for(const line of fs.readFileSync(process.argv[2],'utf8').trim().split('\n')){
  const row=JSON.parse(line);
  if(!score(row).strict)continue;
  passed++;
  function check(mutate){
    const trace=structuredClone(row);
    mutate((kind,i=0)=>trace.events.filter(x=>x.event===kind)[i],trace);
    assert.equal(score(trace).strict,false);
    rejected++;
  }
  check(e=>e('clip',2).sha='bad');
  check(e=>e('held.audio').pending=0);
  check(e=>e('route.end',1).id=e('route.end').id);
  check(e=>e('route.end',1).work='');
  check(e=>e('route.end',1).supported=false);
  check(e=>e('classification',1).intent='ack');
  check(e=>e('handoff').goal+='?');
  check(e=>e('handoff').ms=e('clip',2).ms);
  check(e=>e('submitted').revision--);
  check(e=>e('receipt').id='bad');
  check(e=>e('verified').hash='bad');
  check(e=>e('cutoff').reason='cancel');
  check((e,r)=>r.document+='x');
  check((e,r)=>r.events.push({...e('sink'),ms:e('cutoff').ms}));
  for(const i of [0,1]){
    check(e=>e('quiet',i).seq++);
    check(e=>e('discard',i).epoch=e('held.audio',i).epoch);
    check(e=>e('route.start',i).revision--);
    check((e,r)=>r.events.find(x=>x.event==='step'&&x.seq===e('classification',i).seq).closed=0);
  }
}
console.log({passed,rejected});
