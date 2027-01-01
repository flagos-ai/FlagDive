'use strict';
const {before,test}=require('node:test');
const assert=require('node:assert/strict');
const batches=require('../docs/rua-redirects.json');
let summarize;
before(async()=>{({summarize}=await import('../scripts/rua/redirect-report.mjs'))});

test('scoped trials check the edited deposit, original pick, skill source and both destinations',()=>{
  const {events}=require('../docs/rua-order-scope.json');
  const score=rows=>summarize(rows,{scoped:true});
  const stats=score(events);
  assert.deepEqual([stats.total,stats.currentPassed,stats.nextPassed],[12,6,6]);
  assert.throws(()=>summarize(events));
  assert.throws(()=>score(batches.events));
  for(const mutate of [
    r=>{r.turns[0].changed=[1,3]},
    r=>{r.turns[0].changed=[1]},
    r=>{r.turns[0].disposition='redirected'},
    r=>{r.turns[0].phase='transit'},
    r=>{r.skills[2].source='redirected'},
    r=>{r.skills[2].args.bin='C'},
    r=>{r.skills[3].item=0},
    r=>{r.skills[4].args.bin='A'},
    r=>{r.decisions[0].intent='current:C'},
    r=>{r.evidence.releases=[0,0,1]},
    r=>{r.bins=['C','A']}
  ]){
    const rows=structuredClone(events);
    mutate(rows.find(r=>r.scenario==='nextC'));
    assert.throws(()=>score(rows));
  }
});

test('unaccepted order instructions count as failures and leave the gripper closed',()=>{
  const {speech}=require('../docs/rua-order-scope.json');
  const stats=summarize(speech,{scoped:true});
  assert.deepEqual([stats.total,stats.currentPassed,stats.nextPassed,stats.recognized],[12,6,4,10]);
  const failures=speech.filter(r=>!r.ok);
  assert.deepEqual(failures.map(r=>r.seed),[17,67]);
  for(const row of failures){
    assert.equal(row.scenario,'nextC');
    assert.deepEqual(row.decisions,[]);
    assert.equal(row.turns[0].status_after_listen,'paused');
    assert.equal(row.turns[0].after_listen,'absent');
    assert.deepEqual(row.releases,[]);
    assert.equal(row.skills.at(-1).completed,false);
  }
});

test('the scope retest keeps the original audio and distinguishes a missing action from a rejected instruction',()=>{
  const {speech,retest}=require('../docs/rua-order-scope.json');
  const stats=summarize(retest,{scoped:true});
  assert.deepEqual([stats.total,stats.currentPassed,stats.nextPassed,stats.formatRepairs],[12,5,6,0]);
  for(const row of retest){
    if(!row.ok){
      assert.equal(row.seed,17);
      assert.equal(row.scenario,'currentC');
      assert.match(row.error,/No action proposed/);
      assert.equal(row.turns[0].block_ms,undefined);
      assert.deepEqual(row.releases,[]);
      continue;
    }
    const original=speech.find(s=>s.ok&&s.scenario===row.scenario);
    assert.equal(row.decisions[0].pcm_sha256,original.decisions[0].pcm_sha256);
    assert.equal(row.decisions[0].formatRepairs,0);
  }
  for(const seed of [17,67]){
    const row=retest.find(r=>r.seed===seed&&r.scenario==='nextC');
    assert.equal(row.ok,true);
    assert.deepEqual(row.evidence.settled,['A','C']);
  }
});

test('numbered queue results must prove which deposit changed and verify all three releases',()=>{
  const {events}=require('../docs/rua-order-queue.json');
  const score=rows=>summarize(rows,{queued:true});
  assert.equal(score(events).passed,6);
  for(const mutate of [
    r=>{r.turns[0].changed=[3]},
    r=>{r.turns[0].changed=[3,5]},
    r=>{r.skills[4].args.bin='B'},
    r=>{r.skills[5].generation=0},
    r=>{r.skills[6].item=1},
    r=>{r.evidence.releases=[0,2,1]},
    r=>{r.evidence.settled=['A','B','C']},
    r=>{r.bins=['A','A']},
    r=>{r.decisions[0].intent='order2:B'}
  ]){
    const rows=structuredClone(events);
    mutate(rows.find(r=>r.scenario==='order3B'));
    assert.throws(()=>score(rows));
  }
});

test('queue follow-ups cannot inflate the original result or replace a different trial',async()=>{
  const {queueFollowups}=await import('../scripts/rua/redirect-report.mjs');
  const {speech,followups}=require('../docs/rua-order-queue.json');
  const first=summarize(speech,{queued:true});
  assert.deepEqual([first.total,first.passed,first.interrupted],[6,4,6]);
  assert.deepEqual(first.byOrder,{order2B:3,order3B:1});
  assert.deepEqual(queueFollowups(speech,followups),{total:2,recognized:2,passed:1});
  for(const row of followups){
    const [decision]=row.decisions;
    assert.deepEqual([decision.intent,decision.early,decision.reviews],['order3:B',1,3]);
  }
  const stopped=followups.find(row=>!row.ok);
  assert.equal(stopped.error,'No isolated parcel near point');
  assert.deepEqual(stopped.releases,[0,1]);
  assert.deepEqual(stopped.skills.at(-1).motion,[]);
  for(const row of speech.filter(r=>!r.ok)){
    assert.deepEqual(row.releases,[]);
    assert.equal(row.turns[0].status_after_listen,'paused');
    assert.deepEqual(row.decisions,[]);
  }
  assert.throws(()=>queueFollowups(speech,followups.slice(1)),/Missing/);
  assert.throws(()=>queueFollowups(speech,[followups[0],followups[0]]),/Unexpected/);
  assert.throws(()=>queueFollowups(speech,[speech.find(r=>r.ok)]),/Unexpected/);
  const changed=structuredClone(followups);
  changed[0].decisions[0].pcm_sha256='f'.repeat(64);
  assert.throws(()=>queueFollowups(speech,changed),/Inconsistent/);
});

test('the marked speech cohort keeps the same clips and records the extra place session',()=>{
  const {speech,pickOnly,marked}=require('../docs/rua-order-queue.json');
  const score=rows=>summarize(rows,{queued:true});
  assert.equal(score(pickOnly).passed,3);
  const stats=score(marked);
  assert.deepEqual([stats.total,stats.recognized,stats.passed,stats.emptyPlaceSessions],[6,6,6,1]);
  assert.deepEqual(stats.byOrder,{order2B:3,order3B:3});
  for(const row of marked){
    const reference=speech.find(s=>s.ok&&s.scenario===row.scenario);
    assert.equal(row.decisions[0].pcm_sha256,reference.decisions[0].pcm_sha256);
    assert([1,2,3].includes(row.decisions[0].reviews));
    assert.deepEqual(row.evidence.releases,[0,1,2]);
  }
  const bad=structuredClone(marked);
  bad[0].emptyPlaceSessions=[1,1];
  assert.throws(()=>score(bad),/Invalid place session/);
});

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
