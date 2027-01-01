import assert from 'node:assert/strict';

// Frozen fixtures. Only the synthesized PCM reaches the speech model.
export const scenes=[[17,2000],[53,1950],[67,2050]];
export const clips={
  shortC:'改放 C 箱。',
  politeC:'麻烦把这一件送到 C 箱。',
  politeB:'麻烦把这一件送到 B 箱。',
  againB:'再改一下，放到 B 箱。',
  againC:'再改一下，放到 C 箱。'
};
export const redirects={
  short:['shortC'],polite:['politeC'],cb:['politeC','againB'],bc:['politeB','againC']
};

// Check receipts and simulated outcomes independently of the runner's ok flag.
export function verifyTrace(row){
  const {skills,turns,decisions,evidence}=row;
  assert.equal(row.ticks,scenes.find(([seed])=>seed===row.seed)?.[1]);
  assert.deepEqual(evidence.colors,['red','blue']);
  assert.deepEqual(evidence.lifts,[0,1]);
  assert.deepEqual(evidence.releases,[0,1]);
  assert.equal(evidence.held,null);
  assert.deepEqual(evidence.settled,row.bins);
  assert.deepEqual(evidence.bins,row.bins);
  assert.equal(evidence.intent,turns.at(-1).intent);
  assert.deepEqual(decisions.map(d=>d.intent),turns.map(t=>t.intent));
  for(const [i,turn] of turns.entries()){
    assert.equal(turn.generation,skills[i+1].generation);
    assert.equal(turn.phase,i?'before_open':'transit');
    assert.equal(turn.status_after_listen,'paused');
    assert.equal(turn.at_block,'absent');
    assert.equal(turn.after_listen,'absent');
    if(row.cohort==='synthetic-speech')assert.match(decisions[i].pcm_sha256,/^[0-9a-f]{64}$/);
  }
  for(const [i,skill] of skills.entries()){
    const replacement=i>=2&&i<=turns.length+1;
    assert.equal(skill.source,replacement?'redirected':row.cohort==='events'?'control':'model');
    const grips=skill.motion.filter(m=>m.name==='robot_grip');
    if(!skill.completed)assert.equal(grips.length,0);
    else{
      assert.equal(grips.length,1);
      assert.equal(grips[0].args.closed,skill.name==='pick');
      assert.equal(grips[0].applied,true);
    }
  }
}
