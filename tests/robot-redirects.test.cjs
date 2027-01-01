'use strict';
const {before,test}=require('node:test');
const assert=require('node:assert/strict');
const batches=require('../docs/rua-redirects.json');
let summarize;
before(async()=>{({summarize}=await import('../scripts/rua/redirect-report.mjs'))});

test('all 12 controls and both orders of the second correction are independently scored',()=>{
  const summary=summarize(batches.events);
  assert.equal(summary.total,12);
  assert.equal(summary.singlePassed,6);
  assert.equal(summary.doublePassed,6);
  assert.equal(summary.passed,12);
  assert.equal(summary.verifiedTurns,18);
  assert.equal(summary.medianBlockMs,40);
  assert.equal(summary.medianAckMs,50);
  assert.equal(summary.medianResumeMs,1050);
});

test('a failed attempt does not disappear from the denominator or contribute timings',()=>{
  const rows=structuredClone(batches.events);
  const {seed,scenario,cohort}=rows[2];
  rows[2]={seed,scenario,cohort,ok:false};
  const partial=summarize(rows);
  assert.equal(partial.total,12);
  assert.equal(partial.passed,11);
  assert.equal(partial.verifiedTurns,16);
  const none=summarize(rows.map(r=>({...r,ok:false})));
  assert.equal(none.passed,0);
  assert.equal(none.medianResumeMs,null);
});

test('a later correction needs its own generation, listener and release evidence',()=>{
  for(const mutate of [
    r=>{r.turns[1].intent='C'},
    r=>{r.turns[1].stale_rejected=false},
    r=>{r.turns[1].generation=r.turns[0].generation},
    r=>{r.turns[1].ack_ms=0},
    r=>{r.skills[2].generation=r.skills[1].generation},
    r=>{r.skills[2].completed=true},
    r=>{r.skills[2].motion.push({name:'robot_grip',args:{closed:false},applied:true})},
    r=>{r.skills.at(-1).args.bin='C'},
    r=>{r.bins[0]='C'},
    r=>{r.evidence.releases=[0,0,1]},
    r=>{r.evidence.settled=['B','B']},
    r=>{r.false_completion=1}
  ]){
    const rows=structuredClone(batches.events);
    mutate(rows.find(r=>r.scenario==='cb'));
    assert.throws(()=>summarize(rows));
  }
});

test('missing, repeated or mixed trials cannot substitute for a full cohort',()=>{
  const {events,speech}=batches;
  assert.throws(()=>summarize(events.slice(1)));
  assert.throws(()=>summarize([events[1],...events.slice(1)]));
  assert.throws(()=>summarize([speech[0],...events.slice(1)]));
  assert.throws(()=>summarize([{...events[0],seed:0},...events.slice(1)]));
});

test('spoken batches preserve clip identity and count early proposals separately',()=>{
  const stats=summarize(batches.speech);
  assert.deepEqual([stats.total,stats.singlePassed,stats.doublePassed],[12,6,6]);
  assert.deepEqual([stats.requestedTurns,stats.recognized,stats.verifiedTurns],[18,18,18]);
  assert.deepEqual([stats.early,stats.reminders],[1,2]);
  assert.deepEqual([stats.medianBlockMs,stats.medianAckMs,stats.medianResumeMs],[42,52,3362]);
  const changed=structuredClone(batches.speech);
  changed[0].decisions[0].pcm_sha256='0'.repeat(64);
  assert.throws(()=>summarize(changed),/audio fixture/);
});
