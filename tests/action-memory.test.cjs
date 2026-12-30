'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ActionMemory,RecordedRecovery}=require('../FlagDive/plugins/computer/action-memory.cjs');

test('double-click replay requires a new position or window, reversal is reported, and loops stop',()=>{
  const m=new ActionMemory(),a={action:'double_click',x:23,y:45},back={action:'key',key:'cmd+tab'};
  assert.ok(m.record('double_click',a,'A','A'));
  assert.throws(()=>m.check(a,'A'),/Repeated/);
  m.check({...a,x:25},'A');
  m.check(a,'B');
  m.record('switch_app',back,'A','B');
  assert.ok(m.record('switch_app',back,'B','A'));
  m.record('switch_app',back,'A','B');
  m.record('switch_app',back,'B','A');
  assert.throws(()=>m.check(back,'A'),/route/);
  m.check({action:'key',key:'cmd+backtick'},'A');
  assert.equal(m.snapshot().recent.length,4);
  assert.doesNotMatch(JSON.stringify(m.snapshot()),/23|45|stamp|prior_visible_data/);
});

test('scoped data stays inside the session and recent history omits typed values',()=>{
  const m=new ActionMemory();
  const cmd={action:'type',text:'private'};
  m.record('click',{action:'click',x:1,y:1},'first','first',[{text:'visible'}]);
  assert.equal(m.snapshot('first').prior_visible_data,undefined);
  assert.deepEqual(m.snapshot('other').prior_visible_data,['visible']);
  m.record('type',cmd,'other','other');
  assert.ok(m.edited);
  assert.throws(()=>m.check(cmd,'other'),/Duplicate/);
  assert.doesNotMatch(JSON.stringify(m.snapshot()),/private|first|other/);
  assert.deepEqual(new ActionMemory().snapshot(),{recent:[],edited:false});
});

test('recorded recovery is bounded and replays only original PCM with zero padding',()=>{
  const r=new RecordedRecovery(Buffer.alloc(686,37));
  const safe={idle:13,pending:false,stable:true,edited:false,remaining:25};
  for(const change of [{idle:12},{pending:true},{stable:false},{edited:true},{remaining:8}])
    assert.equal(r.begin({...safe,...change}),false);
  assert.ok(r.begin(safe));
  const p=Buffer.alloc(640),q=Buffer.alloc(640);
  assert.equal(r.fill(p),false);
  assert.equal(r.fill(q),true);
  assert.deepEqual(Buffer.concat([p,q]),Buffer.concat([Buffer.alloc(686,37),Buffer.alloc(594)]));
  assert.equal(r.begin(safe),false);
  assert.equal(r.playing,false);
});

test('notes follow their leaving view, refresh on revisit, and expire with the session',()=>{
  const m=new ActionMemory();
  const move=(from,to,note)=>m.record('switch_app',{action:'key',key:'cmd+tab'},from,to,undefined,note);
  move('a','a','unchanged');
  assert.equal(m.snapshot('a').notes,undefined);
  move('a','b','first');
  move('b','a','second');
  move('a','c','revised');
  assert.deepEqual(m.snapshot('c').notes,['second','revised']);
  move('c','d','last');
  assert.deepEqual(m.snapshot('d').notes,['revised','last']);
  assert.equal(new ActionMemory().snapshot().notes,undefined);
});
