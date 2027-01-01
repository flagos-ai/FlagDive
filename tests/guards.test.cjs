'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {resolve}=require('../third_party/desktop-feedback/guard.cjs');
const {barriers,DecisionGuard}=require('../FlagDive/plugins/computer/guards.cjs');
const {EffectReview}=require('../FlagDive/plugins/computer/live-input.cjs');
const {DenialLoop}=require('../FlagDive/plugins/computer/serial.cjs');

test('the last receipt in a busy batch can surface a withheld hint exactly once',()=>{
  const loop=new DenialLoop(),guard=new DecisionGuard();
  const receive=(id,pending)=>guard.request(1,{cycle:loop.consumed(id,5,'batch-5')},
    ()=>({pending,fresh:true}));
  guard.rejected(1);
  for(let unit=3;unit<=5;unit++){
    loop.rejected(String(unit),'key',{key:'x'},'invalid input');
    if(unit<5)assert.equal(loop.consumed(String(unit),unit,'batch-'+unit),false);
  }
  assert.equal(receive('5',true),undefined);
  assert.equal(receive('other',false).type,'rtc.retry');
  assert.equal(receive('duplicate',false),undefined);
  assert.equal(loop.consumed('later',5,'batch-6'),undefined);
  assert.equal(loop.consumed('later',6,'batch-5'),undefined);
  loop.reset();
  assert.equal(loop.consumed('old',5,'batch-5'),undefined);
});

test('a stop suppresses every hint and retains the highest priority owner',()=>{
  const a={action:'inject',owner:'a',category:'decision',reason:'x'};
  const b={...a,owner:'b',reason:'y'},c={...b,category:'display'};
  const facts={pending:true,fresh:false,unseen:true};
  assert.deepEqual(resolve([a,b,c]).hints,[a,c]);
  assert.deepEqual(resolve([a,...barriers(facts),c]),{action:'block',owner:'delivery',reason:'receipt_pending'});
  const stale=barriers({...facts,retired:true,closed:true});
  assert.deepEqual(resolve([a,...barriers(facts),...stale,c]),
    {action:'escalate',owner:'session',reason:'session_closed'});
  assert.equal(resolve(barriers({fresh:true})).action,'allow');
  assert.throws(()=>resolve([{action:'override',owner:'a',reason:'please'}]),/Invalid/);
  assert.throws(()=>resolve(Promise.resolve([])),/synchronous/);
});

test('refusal wins over idle once, after the model has seen a post-input frame',()=>{
  const guard=new DecisionGuard(),due={idle:true,cycle:true};
  const review=new EffectReview({epoch:1,stamp:'before',serial:6},9);
  const request=state=>guard.request(4,due,()=>({fresh:true,unseen:!review.covered(1,10,20),...state}));
  guard.rejected(4);
  review.observe({epoch:1,stamp:'after',serial:9},14);
  assert.equal(request(),undefined);
  review.observe({epoch:1,stamp:'after',serial:10},15);
  for(const state of [{closed:true},{pending:true},{fresh:false},{retired:true}])
    assert.equal(request(state),undefined);
  assert.equal(guard.canRetry,true);
  assert.deepEqual(request(),{type:'rtc.retry',owner:'recovery',retry:true});
  assert.equal(guard.canRetry,false);
  assert.deepEqual(request(),{type:'rtc.remind',owner:'idle',retry:false});
  guard.rejected(4);
  assert.equal(request(),undefined);
});

test('old refusals cannot arm recovery after takeover or a new input',()=>{
  const guard=new DecisionGuard();
  const cycle=()=>guard.request(2,{cycle:true,idle:false},()=>({fresh:true}));
  guard.rejected(1);
  assert.equal(cycle(),undefined);
  guard.rejected(2);
  guard.posted();
  assert.equal(cycle(),undefined);
  guard.rejected(2);
  assert.equal(cycle().type,'rtc.retry');
  assert.equal(cycle(),undefined);
});
