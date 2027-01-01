'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {check,screen}=require('./literal-audit.cjs');
const {fixtures}=require('./fixtures.cjs');
const {expected}=require('./duet-score.cjs');
test('literal coverage requires all items in order and a closed handoff',()=>{
  const f=fixtures[0];
  const p={key:0,goal:f.turns[0].text,ticks:32,status:'closed',handoffs:1,errors:0};
  assert(check(p,f).literal);
  for(const diff of [{ticks:2},{status:'early'},{errors:1},{handoffs:2},
      {goal:f.judge.rows.map(x=>x[0]).join('、')},{goal:f.judge.rows.slice().reverse().join('、')}]){
    assert(!check({...p,...diff},f).literal);
  }
  assert.throws(()=>screen([p]));
});
test('a pause within an instruction does not truncate full-clip measurement',()=>{
  const {cases,transfer}=require('./literal-input.cjs');
  assert.equal(transfer.length,5);
  assert(transfer.every(r=>r.quiet>=19));
  assert.equal(transfer.filter(r=>cases.find(c=>c.sha===r.sha).quiet<r.quiet).length,2);
});
test('alternate openings use the paired recording and replace a distinct third item',()=>{
  for(let i=1;i<=5;i++){
    const f=expected(i,false,true);
    assert.equal(f.task,'interrupt');
    assert.equal(f.turns[1].file,'revise-0'+(6-i)+'/02.wav');
    assert.notEqual(f.stages[2][2],f.stages[3][2]);
    assert.deepEqual(f.stages[4],f.judge.rows);
  }
});
