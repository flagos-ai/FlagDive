'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {declarations,lowLevel}=require('../FlagDive/plugins/computer/pixels.cjs');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');

test('both arms expose the same low-level controls without targets, transcript or planner',()=>{
  const c=declarations(false),b=declarations(true);
  assert.deepEqual(c.map(t=>t.name).sort(),['click','double_click','finish','key','next_window','scroll','switch_app','type']);
  assert.deepEqual(b,c);
  assert.ok(!b.some(t=>t.name==='observe'));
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
  assert.deepEqual(lowLevel('switch_app',{note:'visible text'}),{action:'key',key:'cmd+tab'});
  assert.throws(()=>lowLevel('switch_app',{steps:null}));
  assert.deepEqual(lowLevel('switch_app',{steps:2}),{action:'key',key:'cmd+tab+tab'});
  assert.throws(()=>lowLevel('switch_app',{steps:3}));
  assert.deepEqual(lowLevel('next_window',{note:'read only'}),{action:'key',key:'cmd+backtick'});
  for(const note of ['a'.repeat(65),'multi\nline',3])
    assert.throws(()=>lowLevel('switch_app',{steps:1,note}));
  assert.deepEqual(declarations().filter(t=>t.parameters.properties.note).map(t=>t.name).sort(),['next_window','switch_app']);
});

test('permission denial cannot be inferred from a damaged or interrupted native reply',()=>{
  const {deniedBeforeInput}=require('../FlagDive/plugins/computer/pixels.cjs');
  assert.ok(deniedBeforeInput({code:77},'not-posted\n'));
  for(const e of [null,{code:1},{code:77,killed:true},{code:77,signal:'SIGTERM'},{code:'ABORT_ERR'}])
    assert.equal(deniedBeforeInput(e,'not-posted'),false);
  assert.equal(deniedBeforeInput({code:77},'changed'),false);
});

test('a receipt reports the last action without revealing a goal or a target',()=>{
  const {feedback}=require('../FlagDive/plugins/computer/pixels.cjs');
  const ack=feedback('double_click',true);
  assert.equal(ack.posted,true);
  assert.equal(ack.window_changed,true);
  assert.equal(ack.task,'in_progress');
  assert.doesNotMatch(JSON.stringify(ack),/elements|领取码|样本|访达|Sample-|\.txt|Safari|AX|brief|transcript|stamp/);
  const blocked=feedback('type',undefined,undefined,'blocked');
  assert.equal(blocked.posted,false);
  assert.equal(blocked.window_changed,undefined);
  assert.equal(blocked.reason,'blocked');
  assert.deepEqual(feedback('click',false,[{role:'test'}]).elements,[{role:'test'}]);
});

test('a mask, a transient window and a held slot cannot satisfy a post-switch check',()=>{
  const {WindowGuard}=require('../FlagDive/plugins/computer/pixels.cjs');
  const guard=new WindowGuard();
  function check(stamp,captured){
    const frame=stamp?{stamp,captured}:undefined;
    guard.update(frame);
    return guard.observed(frame,0,'initial',true,false);
  }
  assert.equal(check('initial',340),false);
  assert.equal(check('flash',360),false);
  assert.equal(check('flash',480),false);
  assert.equal(check(undefined),false);
  assert.equal(check('flash',680),false);
  assert.equal(check('target',700),false);
  assert.equal(check('target',700),false);
  assert.equal(check('target',890),false);
  assert.equal(check('target',900),true);
});

test('a native write denial sticks only to that window for this session',()=>{
  const {WindowGuard}=require('../FlagDive/plugins/computer/pixels.cjs');
  const guard=new WindowGuard();
  guard.denied.add('blocked');
  assert.throws(()=>guard.check('type','blocked'),/denied/);
  guard.check('next_window','blocked');
  guard.check('type','another');
  new WindowGuard().check('type','blocked');
});

test('FC output keeps whole AX entries inside the wire limit',()=>{
  const {feedback}=require('../FlagDive/plugins/computer/pixels.cjs');
  const first={text:'abc'};
  const result=feedback('click',false,[first,{text:'x'.repeat(3000)}]);
  assert.deepEqual(result.elements,[first]);
  assert.ok(JSON.stringify(result).length<=3000);
});
