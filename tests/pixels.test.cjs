'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {declarations}=require('../FlagDive/plugins/computer/pixels.cjs');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');

test('the camera-only arm has no semantic controls, document references, speech transcript or planner',()=>{
  const c=declarations(false),b=declarations(true);
  assert.deepEqual(c.map(t=>t.name),['click','double_click','scroll','key','type','finish']);
  assert.deepEqual(b.slice(0,-1),c);
  assert.equal(b.at(-1).name,'observe');
  for(const t of c){
    assert.equal(t.parameters.additionalProperties,false);
    assert.ok(t.parameters.required.every(k=>['x','y','text','key','lines'].includes(k)));
  }
  assert.doesNotMatch(JSON.stringify(c),/领取码|样本|访达|Sample-|\.txt|Safari|AX|brief|transcript/);
  for(const name of ['request_plan','open_text','focus','save_text','replace'])
    assert.throws(()=>new Realtime({tools:[{name}],scope:'pixels'}),/invalid policy/);
});
