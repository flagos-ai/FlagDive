'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createPlanReview}=require('../FlagDive/solo/plan-review.cjs');
const model='minimax-m4';
const brief='Read the labels and compare totals.';
const env={FLAGDIVE_PLANNER_ORIGIN:'https://planner.invalid',FLAGDIVE_PLANNER_KEY:'offline'};
const item={goal:'compare totals',method:'compare',target:'page'};
const ok=(plan=[item],model='MiniMax-M4')=>({model,choices:[
  {finish_reason:'stop',message:{content:JSON.stringify({plan})}}]});
const ctx={task:'task',generation:1,reason:'complex',signal:new AbortController().signal,current:()=>true};
function review(request,extra={}){
  return createPlanReview({model,brief,targets:['page','draft'],env,request,...extra});
}
test('explicit model and HTTPS origin only, one request per reason family per task',async()=>{
  for(const origin of ['http://example.org','https://u:p@example.org','https://example.org/app'])
    assert.throws(()=>review(null,{env:{...env,FLAGDIVE_PLANNER_ORIGIN:origin}}));
  assert.throws(()=>review(null,{model:'auto'}));
  let sent;
  const p=review(async(_address,data)=>{sent=JSON.stringify(data);return ok()});
  assert.equal(await p.advise({...ctx,reason:'normal'}),null);
  const history=[{name:'readback',target:'page',ok:false,path:'/private',value:'sensitive'},
    ...Array(5).fill({name:'text',target:'page',ok:true}),{name:'readback',target:'unknown'}];
  assert.deepEqual(await p.advise({...ctx,history,jpeg:'sensitive'}),[item]);
  assert.doesNotMatch(sent,/sensitive|private|unknown|"tools"/);
  assert.match(sent,/readback/);
  assert.equal(await p.advise(ctx),null);
  assert.equal(await p.advise({...ctx,reason:'loop',task:'next'}),null);
  assert.deepEqual(await p.advise({...ctx,reason:'loop'}),[item]);
  assert.equal(await p.advise({...ctx,reason:'blocked'}),null);
  assert.equal(p.requests,2);
});
test('rejects invented text, ungranted aliases, tool calls and malformed or mismatched responses',async()=>{
  for(const v of [ok([]),ok([{...item,goal:'click here'}]),ok([{...item,method:'write'}]),
      ok([{...item,target:'other'}]),ok([item,item]),ok([{...item,text:'x'}]),ok([item],'other'),
      {model,choices:[{finish_reason:'stop',message:{...ok().choices[0].message,tool_calls:[]}}]}]){
    assert.equal(await review(async()=>v).advise(ctx),null);
  }
  const deep='deepseek-v4.1-flash';
  assert.deepEqual(await review(async()=>ok([item],deep+'-1214'),{model:deep}).advise(ctx),[item]);
  assert.equal(await review(async()=>ok(),{model:deep}).advise(ctx),null);
});
test('interrupt remains immediate even when transport ignores abort, no late decisions',async()=>{
  const block=Promise.withResolvers(),c=new AbortController(),notes=[];
  const p=review(()=>block.promise,{note:(_,e)=>notes.push(e)});
  const pending=p.advise({...ctx,signal:c.signal});
  assert.equal(await p.advise({...ctx,reason:'loop'}),null);
  c.abort();
  await assert.rejects(pending,{name:'AbortError'});
  block.resolve(ok());
  assert.equal(notes.at(-1).outcome,'cancelled');
  assert.equal(notes.length,2);
});
test('timeouts, revisions and outages return no plan and never fall back across providers',async t=>{
  const keep=setTimeout(()=>{},1000);t.after(()=>clearTimeout(keep));
  const events=[],note=(_,e)=>events.push(e);
  assert.equal(await review(()=>new Promise(()=>{}),{timeoutMs:10,note}).advise(ctx),null);
  assert.equal(events.at(-1).outcome,'timeout');
  let current=true;
  assert.equal(await review(async()=>{current=false;return ok()},{note}).advise({...ctx,current:()=>current}),null);
  assert.equal(events.at(-1).outcome,'stale');
  assert.equal(await review(async()=>{throw Error('private')},{note}).advise(ctx),null);
  assert.equal(events.at(-1).outcome,'unavailable');
  assert.doesNotMatch(JSON.stringify(events),/private|labels|offline/);
});

const {createComputer}=require('../FlagDive/plugins/computer/index.cjs');
test('recovery rechecks original read-only windows and omits IDs, hidden content and drafts',async()=>{
  let window='3',text='a visible label',hidden=false;
  const pc=await createComputer({root:'/tmp/lab',targets:{
    page:{app:'example',path:'/tmp/lab/a'},draft:{app:'editor',path:'/tmp/lab/b',write:true}},
    planner:review(async()=>ok()),async invoke(_,r){
      if(hidden)throw Error('AX hidden');
      return {pid:1,window,path:r.path,app:r.app,ok:true,front:true,elements:[
        {id:'raw',text,role:'label'},{id:'sensitive',text:'editing',editable:true}]};
    }});
  for(const target of ['page','draft'])
    await pc.dispatch({id:target,name:'observe',args:{target},model:'test',generation:0});
  pc.retire(0);
  const read=(targets=['page','draft'])=>pc.recheckReads(1,targets,ctx.signal);
  assert.deepEqual(await read(),[{target:'page',text}]);
  assert.deepEqual(await read(['draft']),[]);
  hidden=true;assert.deepEqual(await read(),[]);hidden=false;
  text='edit';await assert.rejects(read(),/Source changed/);
  window='4';await assert.rejects(read(),/AX target changed/);
  pc.takeover();
  await assert.rejects(read());
});
test('phase two CLI requires explicit model, synopsis and audio before it opens a fixture',()=>{
  const {spawnSync}=require('node:child_process');
  const {resolve}=require('node:path');
  const result=spawnSync(process.execPath,[resolve(__dirname,'../scripts/review-computer.cjs'),'--planner',model],
    {encoding:'utf8'});
  assert.equal(result.status,1);
  assert.match(result.stderr,/--plan-brief/);
});
test('a fresh session can carry Chinese advice and rechecked text within FC byte caps',()=>{
  const {attachReview}=require('../FlagDive/solo/plan-review.cjs');
  const tools=Array.from({length:5},(_,i)=>({name:'t'+i,description:'观察'.repeat(5)}));
  const data=[{target:'page',text:'数'.repeat(60)},{target:'ignored',text:'多'.repeat(400)}];
  const ctx='读取窗口📁'.repeat(42);
  const kept=attachReview(tools,ctx,[item],data);
  assert.deepEqual(kept,{advised:true,kept:1});
  assert.ok(tools.every(t=>Buffer.byteLength(t.description)<=512&&t.description.isWellFormed()));
  assert.ok(tools.some(t=>t.description.includes(JSON.stringify(data[0]))));
  assert.ok(!tools.some(t=>t.description.includes('ignored')));
  assert.throws(()=>attachReview([{description:''}],'语'.repeat(200)),/capacity/);
});
