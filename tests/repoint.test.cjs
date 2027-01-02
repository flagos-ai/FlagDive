'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {FirstClickReview}=require('../FlagDive/plugins/computer/repoint.cjs');
const {decide,toolsFor}=require('../benchmarks/verified.cjs');
const frame=(step,jpeg='static')=>({type:'observation',step,jpeg});
const click={action:'CLICK',x:480,y:540};

function boundary({onRead,receipts=true,errors=0}={}){
  const abort=new AbortController(),log=[];
  let reads=0,closed=false;
  const review=new FirstClickReview({signal:abort.signal,match:async jpeg=>{
    log.push('read');
    assert.equal(jpeg,'static');
    return onRead?onRead(++reads,abort):true;
  }});
  const actor={
    receiptFence(){
      log.push('fence');
      return ()=>{log.push('settled');return closed&&receipts};
    },
    async finish(jpeg){
      log.push('close');
      assert.equal(jpeg,'static');
      closed=true;
      return {errors};
    }
  };
  const step={actor,input:click,before:frame(0),after:frame(1),replace:async()=>{
    assert.equal(closed,true);
    log.push('replace');
  }};
  return {review,abort,step,log};
}

test('a new context needs a real first-click boundary, sealed receipts and matching views',async()=>{
  const {review,step,log}=boundary();
  assert.equal(review.reminder,undefined);
  assert.equal(await review.reconsider(step),true);
  assert.deepEqual(log,['read','fence','close','settled','read','replace','read']);
  assert.match(review.reminder,/No visible change/);
  assert.doesNotMatch(review.reminder,/480|540|static/);
  assert.equal(await review.reconsider(step),false);
  assert.equal(log.filter(v=>v==='replace').length,1);
  const control=boundary();
  assert.equal(await control.review.reconsider({...control.step,replace:undefined}),true);
  assert.deepEqual(control.log,[]);
  assert.equal(control.review.reminder,undefined);
});

test('later inputs, waits, changes and uncertain outcomes cannot start another plan',async()=>{
  for(const sample of [{input:null},{after:frame(1,'new')},{after:null},{before:frame(0,'')},
    {after:{type:'ended'}},{after:frame(2)},{before:frame(2),after:frame(3)},
    {before:{...frame(0),epoch:1},after:{...frame(1),epoch:2}},
    ...['TYPING','SCROLL','MOVE_TO','PRESS','RIGHT_CLICK','DOUBLE_CLICK','WAIT','DONE']
      .map(action=>({input:{...click,action}}))]){
    const {review,step,log}=boundary();
    assert.equal(await review.reconsider({...step,...sample}),false);
    assert.equal(await review.reconsider(step),false);
    assert.deepEqual(log,[]);
  }
});

test('no dispatch after rejected results, a stale scene, or a late cancellation',async()=>{
  for(const options of [{errors:1},{receipts:false},{receipts:null}]){
    const {review,step,log}=boundary(options);
    await assert.rejects(review.reconsider(step),/unverified_receipt/);
    assert.ok(!log.includes('replace'));
    assert.equal(await review.reconsider(step),false);
  }
  for(const phase of [1,2,3]){
    for(const stop of [false,true]){
      const {review,step,log}=boundary({onRead(n,c){
        if(n===phase&&stop)c.abort(Error('stopped'));
        return n!==phase;
      }});
      await assert.rejects(review.reconsider(step),stop?/stopped/:/scene_changed/);
      assert.equal(log.includes('replace'),phase===3);
      assert.equal(log.filter(v=>v==='read').length,phase);
    }
  }
  const {review,step,abort,log}=boundary();
  step.actor.finish=async()=>{abort.abort(Error('takeover'));return {errors:0}};
  await assert.rejects(review.reconsider(step),/takeover/);
  assert.ok(!log.includes('replace'));
});

test('invalid or discontinuous observations keep the unchanged click blocked',async()=>{
  for(const [before,after] of [
    [null,frame(2,'new')],[frame(1),{type:'ended'}],[frame(1),frame(2,'')],
    [frame(1),frame(3,'new')],[frame(1),frame(1,'new')],
    [{...frame(1),epoch:1},{...frame(2,'new'),epoch:2}]
  ]){
    const {review,step}=boundary();
    await review.reconsider(step);
    assert.equal(await review.reconsider({...step,before,after}),false);
    assert.throws(()=>review.check(click,'static'),/repeated_without_change/);
  }
});

test('a confirmed transition retires the old point, a wait on the same image does not',async()=>{
  const {review,step}=boundary();
  await review.reconsider(step);
  for(const action of ['CLICK','DOUBLE_CLICK'])
    assert.throws(()=>review.check({...click,action},'static'),/repeated_without_change/);
  review.check({...click,x:481},'static');
  await review.reconsider({...step,input:{action:'WAIT'},before:frame(1),after:frame(2)});
  assert.throws(()=>review.check(click,'static'),/repeated_without_change/);
  await review.reconsider({...step,before:frame(2),after:frame(3,'new')});
  review.check(click,'static');
  assert.equal(review.reminder,undefined);
});

test('Pi checks the screen around the locator and blocks stale or repeated proposals',async()=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const mode of ['same','different','before','during','cancel','invalid','unknown']){
    const {review,step,abort}=boundary();
    await review.reconsider(step);
    const receipts=[],inputs=[];
    let lookups=0,reads=0;
    review.match=async()=>++reads!==(mode==='before'?1:mode==='during'?2:-1);
    const actor={clickReview:review,locate:async()=>{
      lookups++;
      if(mode==='cancel')abort.abort(Error('stopped'));
      return mode==='same'?'250,500':'750,500';
    },snapshot:()=>receipts.length?null:{name:'pointer',id:'fresh',
      args:mode==='invalid'?{kind:'click',point:'750,500'}:{kind:'click',target:'new description'}},
    reply:(_,r)=>{receipts.push(r);return true}};
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',actor)}]});
    const pending=decide({runtime,actor,note(){},observation:frame(1),signal:abort.signal,
      step:async input=>{
        inputs.push(input);
        if(mode==='unknown')throw Error('dispatch uncertain');
        return frame(2,'new');
      }});
    if(['cancel','unknown'].includes(mode))await assert.rejects(pending);
    else await pending;
    assert.equal(lookups,['before','invalid'].includes(mode)?0:1);
    assert.equal(inputs.length,['different','unknown'].includes(mode)?1:0);
    if(inputs.length)assert.deepEqual(inputs[0],{action:'CLICK',x:1439,y:540});
    if(mode==='same')assert.equal(receipts[0].status,'repeated_without_change');
    if(['before','during'].includes(mode))assert.equal(receipts[0].status,'scene_changed');
  }
});
