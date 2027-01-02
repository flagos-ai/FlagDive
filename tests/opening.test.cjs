'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {OpeningDecision}=require('../FlagDive/plugins/computer/opening.cjs');
const view={type:'observation',step:0,jpeg:'screen'};

function start(settled=true,errors=0){
  const cancel=new AbortController(),steps=[];
  const signal=cancel.signal;
  const actor={
    receiptFence(){return ()=>settled},
    async finish(){steps.push('drain');return {errors}}
  };
  const opening=new OpeningDecision({signal,note(){},
    match:async(_,phase)=>{steps.push(phase);return true},
    replace:async()=>{steps.push('replace');return {actor:{}}}});
  return {actor,opening,steps,cancel};
}

test('permission, focus, unconfirmed delivery and missing receipts cannot arm a new connection',async()=>{
  for(const [status,sent] of [['operator_veto',true],['field_mismatch_refocus',true],
    ['posting_unknown',true],['outside_input_grant',true],['target_unconfirmed',false],
    ['scene_changed',true],['unknown',true]]){
    const {actor,opening,steps}=start();
    opening.rejected(status,sent);
    opening.rejected('pointer_requires_kind_and_point',true);
    assert.equal(await opening.renew(actor,view),undefined);
    assert.deepEqual(steps,[]);
  }
  for(const [settled,errors] of [[null,0],[false,0],[true,1]]){
    const {actor,opening,steps}=start(settled,errors);
    await assert.rejects(opening.renew(actor,view),/unverified/);
    assert.deepEqual(steps,['before','drain']);
    assert.equal(await opening.renew(actor,view),undefined);
  }
});

test('a single task gets at most one replacement even with overlapping requests',async()=>{
  const {actor,opening,steps}=start();
  const [first,second]=await Promise.all([opening.renew(actor,view),opening.renew(actor,view)]);
  assert.ok(first.actor);
  assert.equal(second,undefined);
  assert.deepEqual(steps,['before','drain','closed','replace','connected']);
});

test('adaptive cannot stack policies, downgrade checks or change the pointer grant',()=>{
  const {interfaceFor,toolsFor}=require('../benchmarks/verified.cjs');
  const {spawnSync}=require('node:child_process');
  for(const locate of [true,false]){
    const base=interfaceFor('adaptive',locate);
    assert.deepEqual(base,interfaceFor('grouped',locate));
    const grant=toolsFor('bound',base),next=toolsFor('bound',{...base,splitPointer:true});
    const group=grant.find(t=>t.name==='pointer');
    const names=group.parameters.properties.kind.description.replace(/ or /,', ').slice(0,-1).split(', ');
    const kept=grant.filter(t=>t!==group);
    assert.deepEqual(next.slice(0,kept.length),kept);
    const points=next.slice(kept.length);
    assert.deepEqual(points.map(t=>t.name),names);
    for(const t of points)assert.deepEqual(t.parameters.required,[locate?'target':'point']);
  }
  function profile(policy,followup){
    return spawnSync(process.execPath,[require.resolve('../benchmarks/verified.cjs'),'--profile','4'],{
      encoding:'utf8',env:{...process.env,FD_OSWORLD_POLICY:policy,FD_OSWORLD_TRACK:'solo',
        FD_OSWORLD_INTERFACE:'adaptive',FD_OSWORLD_FOLLOWUP:followup,FD_OSWORLD_CHECK_POINTER:'0'}});
  }
  assert.equal(JSON.parse(profile('bound','0').stdout).checkPointer,true);
  assert.notEqual(profile('bound','1').status,0);
  assert.notEqual(profile('baseline','0').status,0);
});
