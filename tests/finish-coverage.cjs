'use strict';
// Read-only replay. No desktop authority. Export only event counts.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {EffectReview}=require('../FlagDive/plugins/computer/live-input.cjs');

function audit(file){
  const captures=new Map(),requests=new Map(),claims=new Map(),posts=new Map();
  let accepted=0,unit=0,stack,current;
  const counts={posted:0,reviewed:0,second_capture:0,cross_unit:0,
    offered:0,first_only:0,submitted:0,submitted_first_only:0};
  for(const line of fs.readFileSync(file,'utf8').trim().split('\n')){
    const e=JSON.parse(line);
    if(e.type==='trial'){
      stack=e.hz*e.unit_ms/1000;
      assert.ok(Number.isSafeInteger(stack)&&stack>0);
    }
    if(e.type==='capture')captures.set(e.id,e);
    if(e.type==='input.request')requests.set(e.id,e.frame);
    if(e.type==='input.posted'){
      const before=captures.get(requests.get(e.id));
      current=new EffectReview(before,e.through);
      posts.set(e.id,current);
      counts.posted++;
    }
    if(e.type==='frame'&&current&&!e.retired&&e.app!=='Mask')
      current.observe(captures.get(e.capture_id),e.index);
    if(e.type==='input.review'){
      const review=posts.get(e.id);
      assert.equal(review.first,e.first_slot);
      assert.equal(review.changed,e.changed);
      if(e.effect_slot!==undefined)assert.equal(review.effectSlot,e.effect_slot);
      counts.reviewed++;
      if(review.effectSlot!==undefined&&review.effectSlot!==review.first){
        counts.second_capture++;
        if(Math.floor(review.effectSlot/stack)!==Math.floor(review.first/stack))counts.cross_unit++;
      }
    }
    if(e.type==='unit.done')assert.equal(e.index,unit++);
    if(e.type==='image.accepted')assert.equal(e.index,accepted++);
    if(e.type==='tool_call'&&e.name==='finish'){
      const first=!!current?.covered(unit,stack,accepted)&&!current.effectCovered(unit,stack,accepted);
      claims.set(e.id,first);
      counts.offered++;
      if(first)counts.first_only++;
    }
    if(e.type==='tool_result'&&e.result?.action==='finish'&&e.result.posted){
      assert.ok(claims.has(e.id));
      counts.submitted++;
      if(claims.get(e.id))counts.submitted_first_only++;
    }
  }
  assert.ok(stack);
  return counts;
}

const files=process.argv.slice(2);
assert.ok(files.length);
for(const [i,file] of files.entries()){
  const row=audit(file);
  if(!i)console.log(['trial',...Object.keys(row)].join(','));
  console.log([i+1,...Object.values(row)].join(','));
}
