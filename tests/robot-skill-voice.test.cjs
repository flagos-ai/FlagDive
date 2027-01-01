'use strict';
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
const batches=require('../docs/rua-skill-voice.json');
let summarize;
before(async()=>{({summarize}=await import('../scripts/rua/skill-voice-report.mjs'))});

test('every voice batch keeps all phases, including unsuccessful trials',()=>{
  for(const rows of Object.values(batches)){
    const result=summarize(rows);
    assert.equal(result.total,5);
    assert.equal(result.passed+result.failed,5);
    assert.deepEqual(rows.map(r=>r.when),['transit','before_open','after_release','after_settlement','pause']);
  }
  assert.equal(summarize(batches.events).passed,5);
  assert.equal(summarize(batches.first).passed,4);
  assert.equal(summarize(batches.review).passed,3);
  assert.deepEqual(summarize(batches.scoped),{
    cohort:'synthetic-speech',total:5,passed:5,failed:0,
    median_block_ms:42,median_ack_ms:52,median_resume_ms:3024
  });
  for(const row of batches.scoped){
    assert.equal(row.skills.filter(s=>s.source==='model').length,4);
    assert.deepEqual(row.picks.map(p=>p.views.length),[3,3]);
    assert.equal(row.reviews,undefined);
  }
  assert.equal(summarize([batches.first[3]]).median_block_ms,null);
  assert.throws(()=>summarize([...batches.events,batches.events[0]]),/duplicate/);
  assert.throws(()=>summarize([batches.first[0],batches.events[1]]),/mixed/);
});

test('a superseded place cannot claim a release or change the next parcel',()=>{
  for(const change of [
    row=>{row.skills[1].completed=true},
    row=>{row.skills[1].motion.push({name:'robot_grip',args:{closed:false},applied:true})},
    row=>{row.skills[2].generation=row.skills[1].generation},
    row=>{row.skills[2].args.bin='B'},
    row=>{row.skills[4].args.bin='C'},
    row=>{row.bins[1]='C'},
    row=>{row.stale=1},
    row=>{row.decisions[0].intent='A'},
    row=>{row.status_after_listen='active'},
  ]){
    const row=structuredClone(batches.events[0]);
    change(row);
    assert.throws(()=>summarize([row]));
  }
});

test('unknown placement needs readback, confirmed placement cannot be replayed, pause needs resume',()=>{
  const [,,pending,late,pause]=structuredClone(batches.events);
  pending.uncertain_blocked=false;
  late.skills.push(late.skills[1]);
  pause.decisions.pop();
  for(const row of [pending,late,pause])assert.throws(()=>summarize([row]));
});
