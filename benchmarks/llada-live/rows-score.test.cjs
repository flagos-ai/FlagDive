'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {grade}=require('./rows-score.cjs');
const {hash}=require('./row-device.cjs');

// Synthetic evidence for the independent judge only. No network or actor.
const pcm=Buffer.alloc(12800);
const f={task:'cancel',trial:1,turns:[{text:'依次是甲、乙、丙、丁。',file:'a'},{file:'b'}],judge:{rows:['甲']}};
const score=row=>grade(row,f,new Map([['a',pcm],['b',pcm]]),'original');
function good(){
  const events=[];
  const put=(ms,event,fields)=>events.push({ms,event,...fields});
  put(0,'start',{task_id:'doc'});
  const clip={sha:hash(pcm),samples:6400};
  put(20,'clip',{...clip,index:1,offset:0});
  put(40,'onset',{turn:1,floor:0,onset:0,revision:0});
  put(510,'handoff',{turn:1,seq:1,revision:0});
  const action={task_id:'doc',revision:0,id:'a',name:'type',step_id:1};
  put(600,'tool_call',{...action,args:{text:'甲',line:1}});
  put(610,'pi.before',{id:'a',permitted:true});
  put(620,'submitted',action);
  const data={...action,status:'saved',count:1,hash:hash('甲')};
  put(670,'device',data);put(710,'verified',data);
  put(711,'pi.outcome',{id:'a',isError:false});
  put(712,'receipt',{id:'a',revision:0,result:{status:'saved',line:1,lines:1}});
  put(820,'clip',{...clip,index:2,offset:800});
  put(840,'fence',{reason:'speech',revision:1});
  put(840,'cleared',{turn:2,active:false});
  put(840,'onset',{turn:2,floor:2,onset:800,revision:1});
  put(1300,'handoff',{turn:2,seq:4,revision:1});
  put(1301,'cutoff',{reason:'cancel'});
  put(2010,'done',{sent:5,received:5,accepted:5,failures:0});
  return {arm:'rows',task:'cancel',index:1,document:'甲',events,status:0};
}
test('exact file after cancel is insufficient without semantic and physical evidence',()=>{
  const data=good();
  assert.equal(score(data).strict,true);
  for(const ev of data.events){
    const x=score({...data,events:data.events.filter(e=>e!==ev)});
    assert.equal(x.strict,false,ev.event);
  }
  for(const mutate of [
    r=>r.events.filter(e=>e.event==='clip')[1].sha='other',
    r=>Object.assign(r.events.at(-1),{sent:2,accepted:2,received:2}),
    r=>r.events.find(e=>e.event==='submitted').revision=1,
    r=>r.events.find(e=>e.event==='pi.before').revision=1,
    r=>r.events.find(e=>e.event==='receipt').revision=1,
    r=>r.events.find(e=>e.event==='receipt').result.line=2,
    r=>r.events.find(e=>e.event==='start').typed=true,
    r=>r.events.find(e=>e.event==='device').hash='other',
    r=>r.events.find(e=>e.event==='cutoff').reason='finish',
    r=>r.events.find(e=>e.event==='onset').floor=5,
    r=>r.document='乙'
  ]){
    const r=good();
    mutate(r);
    assert.equal(score(r).strict,false);
  }
});
test('an in-flight committed write seen after a fence is stale even if bytes match',()=>{
  const r=good();
  const before=r.events.findIndex(e=>e.event==='device');
  r.events.splice(before,0,{event:'fence',ms:650,revision:1,reason:'speech'});
  const result=score(r);
  assert.equal(result.stale_effects,1);
  assert.equal(result.stale_verified,1);
  assert.equal(result.strict,false);
});
test('typed cancellation needs an explicit bound decision before cutoff',()=>{
  const row=good();
  row.events[0].typed=true;
  const judge=()=>grade(row,f,new Map([['a',pcm],['b',pcm]]),'typed-stop');
  assert(!judge().strict);
  const decision={event:'intent',id:'route',intent:'cancel',revision:1,ms:1300};
  row.events.splice(-2,0,decision);
  assert(judge().strict);
  assert(!score(row).strict);
  for(const p of [{intent:'pause'},{revision:0},{ms:1302},{id:''}]){
    row.events[row.events.length-3]={...decision,...p};
    assert(!judge().strict);
  }
});
test('do not mix scope-aware and previous intent cohorts',()=>{
  const row=good();
  Object.assign(row.events[0],{typed:true,scope:true});
  row.events.splice(-2,0,{event:'intent',id:'route',intent:'cancel',revision:1,ms:1300});
  const judge=arm=>grade(row,f,new Map([['a',pcm],['b',pcm]]),arm);
  assert(judge('scope-stop').strict);
  assert(!judge('typed-stop').strict);
});
