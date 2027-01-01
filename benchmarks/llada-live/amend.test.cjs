'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {SplitTurn}=require('./split-turn.cjs');
const {target,scoped}=require('./row-scope.cjs');
const lane=s=>({state:'response',delegations:[s]});
function state(){
  const t=new SplitTurn(()=>{},true,true,false,true,true);
  t.consume({seq:0,lanes:{goal:lane('initial')}});
  const old=t.take(false);
  t.boundary(1,0);
  t.quiet(1,0);
  const ticket=t.consume({seq:1,lanes:{control:lane('edit1')}});
  assert(!t.current(old));
  assert.throws(()=>t.boundary(2,0));
  t.resolve(ticket,'revise');
  assert(!t.take(true));
  const grant=t.take(false);
  assert(t.current(grant)&&t.muted);
  assert.equal(grant.original,'initial');
  assert.deepEqual(grant.goals,['edit1']);
  t.boundary(2,0);
  assert(!t.current(grant));
  assert.throws(()=>t.resolve(ticket,'revise'));
  t.quiet(2,0);
  return t;
}
test('a second correction consumes new authority, cancellation and generic regrants stay frozen',()=>{
  for(const intent of ['revise','cancel','pause','hold','carry','ack','mute']){
    const t=state();
    const ticket=t.consume({seq:2,lanes:{control:lane('edit2')}});
    t.resolve(ticket,intent);
    assert(t.muted);
    const r=t.take(false);
    if(intent==='revise')assert.deepEqual(r.goals,['edit2']);
    else assert(!r);
    assert(!t.take(false));
  }
});
test('scope veto binds the first edit and protects settled content',async()=>{
  for(const s of ['先别改第2行','第2行改成测试，第四行换成别的','删除第3行','第二行改成内容？','第一行改成甲，暂停'])assert(!target(s));
  const claim=target('将文档第二行改成南山，保持其余内容不变');
  assert.deepEqual(claim,{line:2,text:'南山'});
  const lines=['甲','乙'];
  const submit=scoped(async(call,check,before)=>{
    before(call.args);
    lines[call.args.line-1]=call.args.text;
    return {status:'saved'};
  },claim,'甲、乙、丙',()=>lines.slice());
  const send=(line,text)=>submit({name:'type',args:{line,text}});
  await assert.rejects(submit({name:'finish'}));
  await assert.rejects(send(1,'南山'));
  await assert.rejects(send(2,'南'));
  await send(2,'南山');
  await assert.rejects(send(2,'乙'));
  await assert.rejects(send(3,'新'));
  await send(3,'丙');
  assert.deepEqual(lines,['甲','南山','丙']);
});
