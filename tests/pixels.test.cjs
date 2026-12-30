'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {declarations,lowLevel}=require('../FlagDive/plugins/computer/pixels.cjs');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');

test('the camera-only arm has no semantic controls, document references, speech transcript or planner',()=>{
  const c=declarations(false),b=declarations(true);
  assert.deepEqual(c.map(t=>t.name),['click','double_click','scroll','switch_app','next_window','key','type','finish']);
  assert.deepEqual(b.slice(0,-1),c);
  assert.equal(b.at(-1).name,'observe');
  for(const t of c){
    assert.equal(t.parameters.additionalProperties,false);
    assert.ok(t.parameters.required.every(k=>['x','y','text','key','lines','steps'].includes(k)));
  }
  assert.doesNotMatch(JSON.stringify(c),/领取码|样本|访达|Sample-|\.txt|Safari|AX|brief|transcript/);
  for(const name of ['request_plan','open_text','focus','save_text','replace'])
    assert.throws(()=>new Realtime({tools:[{name}],scope:'pixels'}),/invalid policy/);
});

test('window and application actions are keyboard equivalents without target selection',()=>{
  assert.deepEqual(lowLevel('next_window',{}),{action:'key',key:'cmd+backtick'});
  assert.deepEqual(lowLevel('switch_app',{steps:1}),{action:'key',key:'cmd+tab'});
  assert.deepEqual(lowLevel('switch_app',{steps:2}),{action:'key',key:'cmd+tab+tab'});
  assert.throws(()=>lowLevel('switch_app',{steps:3}));
});
