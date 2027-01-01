'use strict';
// Counterfactual veto only. Use archived labels and never synthesize new calls.
const {pair,prompts,score}=require('./phase-audit.cjs');
const {verify}=require('./route-proof.cjs');
const {digest}=require('./phase-route.cjs');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const read=f=>fs.readFileSync(f,'utf8').trim().split('\n').map(JSON.parse);
const rows=pair(read(process.argv[2]));
const reply=read(process.argv[3]),keys=prompts(rows);
const changed=reply.map((r,i)=>{
  const goal=keys[i];
  assert.equal(r.hash,digest(goal));
  if(r.intent!=='cancel')return r;
  assert.equal(r.proposed,'cancel');
  const intent=verify(goal,{intent:r.proposed,voice:r.voice,work:r.work},true);
  return {...r,intent,supported:intent===r.proposed};
});
const before=score(rows,reply,true),after=score(rows,changed,true);
console.log('task,n,old_cancel,retained_cancel,held,unique_vetoes');
for(const task of ['backchannel','interrupt','pause','revise','cancel']){
  const group=before.map((r,i)=>[r,after[i]]).filter(([r])=>r.task===task);
  const prior=group.filter(([r])=>r.intent==='cancel');
  const held=prior.filter(([,r])=>r.intent==='hold');
  assert.equal(group.length,40);
  assert.equal(prior.length,held.length+prior.filter(([,r])=>r.intent==='cancel').length);
  console.log([task,group.length,prior.length,prior.length-held.length,held.length,
    new Set(held.map(([r])=>r.digest)).size].join(','));
}
