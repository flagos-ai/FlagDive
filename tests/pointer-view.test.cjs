'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {pointerView}=require('../benchmarks/pointer-view.cjs');
const {command,decide,toolsFor}=require('../benchmarks/verified.cjs');

const frame=step=>({type:'observation',step,jpeg:'raw'});
const click=command('click',{point:'500,500'});
const ask=id=>({name:'pointer',id,args:{kind:'click',point:'500,500'}});
async function runtime(){
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  return createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
}

test('only the immediate click observation can supply a model-only image once',()=>{
  const a=pointerView(p=>p),b=pointerView(assert.fail);
  const f=frame(1);
  for(const action of ['CLICK','RIGHT_CLICK','DOUBLE_CLICK']){
    a.posted({...click,action},f);
    assert.equal(b.take(f),undefined);
    assert.deepEqual(a.take(f)(),{jpeg:'raw',x:960,y:540});
    assert.equal(a.take(f),undefined);
  }
  a.posted(click,f);
  assert.equal(a.take({...f}),undefined);
  assert.equal(a.take(f),undefined);
  a.posted(click,f);
  f.jpeg='changed';
  assert.equal(a.take(f),undefined);
  for(const action of ['SCROLL','MOVE_TO','WAIT','TYPING','DONE']){
    a.posted(click,f);
    a.posted({...click,action},f);
    assert.equal(a.take(f),undefined);
  }
  a.posted(click,{type:'terminal'});
  assert.equal(a.take(f),undefined);
  assert.throws(()=>a.posted({...click,x:-1},f),/invalid click/);
});

test('the cue cannot make an unchanged screen count as progress or reach a retry',async()=>{
  const images=[],checks=[],facts=[],posts=[],stamps=[];
  const queue=[ask('1'),null,ask('2')];
  const actor={
    pointerView:pointerView(()=> 'marked'),
    snapshot:jpeg=>{images.push(jpeg);return queue.shift()},
    matchView:jpeg=>{checks.push(jpeg);return jpeg==='raw'},
    reply:(_,result)=>facts.push(result.status)
  };
  const guard={check(){},record:(_,before,after)=>stamps.push([before.stamp,after.stamp])};
  const options={actor,runtime:await runtime(),signal:new AbortController().signal,guard,bound:true,note(){},
    step:async input=>{posts.push(input);return frame(posts.length)}};
  const first=await decide({...options,observation:frame(0)});
  const second=await decide({...options,observation:first});
  assert.deepEqual(second,frame(2));
  assert.deepEqual(posts,[click,click]);
  assert.deepEqual(images,['raw','marked','raw']);
  assert.deepEqual(checks,['raw','raw']);
  assert.deepEqual(facts,['screen_unchanged','screen_unchanged']);
  assert.deepEqual(stamps,[['raw','raw'],['raw','raw']]);
});

test('a rejected proposal consumes the cue even if Pi retries on the same observation',async()=>{
  const images=[],receipts=[],observation=frame(1),view=pointerView(()=> 'marked');
  view.posted(click,observation);
  const queue=[{id:'bad',name:'pointer',args:{point:'500,500'}},ask('ok')];
  const actor={pointerView:view,matchView:jpeg=>jpeg==='raw',
    snapshot:jpeg=>{images.push(jpeg);return queue.shift()},
    reply:(id,result)=>receipts.push([id,result.posted])};
  const next=await decide({actor,runtime:await runtime(),signal:new AbortController().signal,
    observation,step:()=>frame(2),note(){}});
  assert.equal(next.step,2);
  assert.deepEqual(images,['marked','raw']);
  assert.deepEqual(receipts,[['bad',false],['ok',true]]);
});

test('a stale view or cancellation while rendering prevents the next input',async()=>{
  const pi=await runtime();
  for(const mode of ['stale','no reader','abort']){
    const cancel=new AbortController(),observation=frame(1),facts=[];
    const view=pointerView(async()=>{if(mode==='abort')cancel.abort();return 'marked'});
    view.posted(click,observation);
    const actor={pointerView:view,snapshot:mode==='abort'?assert.fail:()=>ask('1'),
      reply:(_,result)=>facts.push(result)};
    if(mode==='stale')actor.matchView=jpeg=>{assert.equal(jpeg,'raw');return false};
    const result=decide({actor,runtime:pi,signal:cancel.signal,observation,step:assert.fail,note(){}});
    if(mode==='abort'){
      await assert.rejects(result,{name:'AbortError'});
      assert.deepEqual(facts,[]);
    }else{
      assert.equal(await result,null);
      assert.deepEqual(facts,[{posted:false,status:'scene_changed'}]);
    }
    assert.equal(view.take(observation),undefined);
  }
});
