import assert from 'node:assert/strict';

// Frozen fixtures. Only the synthesized PCM reaches the speech model.
export const scenes=[[17,2000],[53,1950],[67,2050]];
export function queueColors(seed){
  return ['red','blue',seed===17?'red':'blue'];
}
// Orders 1, 2, 3 start in A, A, C. Only the named order goes to B.
export const queueCases={
  order2B:{text:'二号订单改放到 B 箱。',intent:'order2:B',when:'transit',bins:['A','B','C'],step:3},
  order3B:{text:'三号订单改放到 B 箱。',intent:'order3:B',when:'transit',bins:['A','A','B'],step:5}
};
// Paired trials differ only in the spoken reference within each phase.
export const orderScopes={
  currentB:{text:'这一件改放到 B 箱。',intent:'current:B',when:'transit',bins:['B','A']},
  nextB:{text:'下一件改放到 B 箱。',intent:'next:B',when:'transit',bins:['A','B']},
  currentC:{text:'这一件改放到 C 箱。',intent:'current:C',when:'before_open',bins:['C','A']},
  nextC:{text:'下一件改放到 C 箱。',intent:'next:C',when:'before_open',bins:['A','C']}
};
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
  const queued=Object.hasOwn(queueCases,row.scenario);
  const scope=queued?queueCases[row.scenario]:orderScopes[row.scenario];
  assert.equal(row.ticks,scenes.find(([seed])=>seed===row.seed)?.[1]);
  const items=queued?[0,1,2]:[0,1];
  assert.deepEqual(evidence.colors,queued?queueColors(row.seed):['red','blue']);
  assert.deepEqual(evidence.lifts,items);
  assert.deepEqual(evidence.releases,items);
  assert.equal(evidence.held,null);
  assert.deepEqual(evidence.settled,row.bins);
  assert.deepEqual(evidence.bins,row.bins);
  assert.equal(evidence.intent,turns.at(-1).intent);
  assert.deepEqual(decisions.map(d=>d.intent),turns.map(t=>t.intent));
  for(const [i,turn] of turns.entries()){
    assert.equal(turn.generation,skills[i+1].generation);
    assert.equal(turn.phase,scope?.when??(i?'before_open':'transit'));
    assert.equal(turn.status_after_listen,'paused');
    assert.equal(turn.at_block,'absent');
    assert.equal(turn.after_listen,'absent');
    if(row.cohort==='synthetic-speech')assert.match(decisions[i].pcm_sha256,/^[0-9a-f]{64}$/);
  }
  for(const [i,skill] of skills.entries()){
    const replacement=i>=2&&i<=turns.length+1;
    const source=queued||scope?.intent.startsWith('next:')?'resumed':'redirected';
    if(queued)assert.equal(skill.generation,skills[i<2?0:2].generation);
    assert.equal(skill.source,replacement?source:row.cohort==='events'?'control':'model');
    const grips=skill.motion.filter(m=>m.name==='robot_grip');
    if(!skill.completed)assert.equal(grips.length,0);
    else{
      assert.equal(grips.length,1);
      assert.equal(grips[0].args.closed,skill.name==='pick');
      assert.equal(grips[0].applied,true);
    }
  }
}
