'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {SplitTurn}=require('./split-turn.cjs');
const lane=(label)=>({state:'response',protocol_errors:[],delegations:[label]});
const init=()=>new SplitTurn(()=>{});
test('an old task cannot execute across a boundary without affirmative control',()=>{
  const t=init();
  t.consume({seq:0,lanes:{goal:lane('requested edit')}});
  const old=t.take(false);
  assert(t.current(old));
  t.boundary(1,480);
  assert(!t.current(old));
  assert(t.held&&t.muted);
  assert.equal(t.take(false),undefined);
  t.consume({seq:1,lanes:{control:lane('静音继续')}});
  const fresh=t.take(false);
  assert(t.current(fresh)&&!t.current(old)&&t.muted);
  assert.deepEqual(fresh.goals,old.goals);
  assert.equal(t.take(false),undefined);
});
test('allow a late goal after ack, but not speech text, duplicate or open fragments',()=>{
  const t=init();
  t.boundary(0,0);
  t.consume({seq:0,lanes:{control:lane('附和。')},delegations:['voice']});
  assert(!t.muted);
  assert(!t.take(false));
  t.consume({seq:1,lanes:{goal:{state:'response',text:'cmd',delegations:[]}}});
  assert(!t.take(false));
  t.consume({seq:2,lanes:{goal:lane('task')}});
  assert(!t.take(true));
  assert.equal(t.take(false).goals[0],'task');
  assert.throws(()=>t.consume({seq:3,lanes:{goal:lane('again')}}));
});
test('cancellation, change, pause, unbound and unknown control never release a pending goal',()=>{
  for(const label of ['取消','暂停','修改','待确认','静音继续，取消','unknown']){
    const t=init();
    t.boundary(0,0);
    t.consume({seq:0,lanes:{goal:lane('task'),control:lane(label)}});
    assert(!t.take(false));
    assert(t.muted);
  }
  assert.throws(()=>init().consume({seq:0,lanes:{control:lane('附和')}}));
  assert.throws(()=>init().consume({seq:0,lanes:{goal:{...lane('edit'),protocol_errors:['bad']}}}));
});
