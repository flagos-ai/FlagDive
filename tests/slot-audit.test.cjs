'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {observe}=require('./slot-audit.cjs');

test('slot observer keeps call and receipt boundaries without request content',()=>{
  const rows=[],a=observe(rows);
  const open=id=>a.incoming({type:'session.created',session:{id}});
  const end=(i,duration_ms=1000)=>a.incoming({type:'sglang.unit.done',unit_id:'unit_'+i,
    sglang:{media_time:{duration_ms}}});
  open('private-session');
  a.incoming({type:'response.function_call_arguments.done',arguments:'private-value'});
  a.note('tool_call',{id:'private-id'});
  end(0);
  a.note('pi.dispatch',{});a.note('decision.challenge',{});
  a.note('decision.followup',{reason:'finish.review',same:true});
  a.incoming({type:'conversation.item.done',item:{type:'function_call_output',output:'private-result'}});
  end(1);a.note('no_call',{});
  end(2,0);
  open('private-next');end(0);
  assert.deepEqual(rows.map(r=>[r.unit,r.wire,r.applied,r.proposals,r.idle]),[
    [0,1,0,1,0],[1,0,1,0,1],[0,0,0,0,0]
  ]);
  assert.equal(rows[0].challenged,true);
  assert.equal(rows[1].reserved,true);
  assert.notEqual(rows[0].session,rows[2].session);
  assert.doesNotMatch(JSON.stringify(rows),/private/);
  assert.throws(()=>end(2),/clock/);
});
