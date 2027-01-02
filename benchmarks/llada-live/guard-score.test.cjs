'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {audit}=require('./guard-score.cjs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();
const {hash}=require('./row-device.cjs');

function trace(intent){
  const task=intent==='pause'?'backchannel':'interrupt';
  const events=[],add=(ms,event,data)=>events.push({event,ms,...data});
  const audio=(name,i)=>clips.get(fixtures.find(f=>f.task===name&&f.trial===1).turns[i].file);
  const a=audio(task,0),b=audio(intent,1);
  const at=12000,end=at+b.length/32;
  add(0,'start',{split:true,typed:true,route:true,feedback:true,browserClock:true});
  add(20,'clip',{offset:0,samples:a.length/2,index:1,sha:hash(a)});
  add(60,'onset',{revision:0});
  add(at-500,'sink',{active:true,epoch:2});
  add(at,'clip',{offset:at,samples:b.length/2,index:2,sha:hash(b),playing:true});
  add(at+30,'fence',{reason:'speech',revision:1});
  add(at+31,'held.audio',{active:true,pending:960,epoch:2});
  add(at+31,'onset',{floor:1,turn:2,revision:1});
  add(at+32,'sink',{active:false,pending:960,held:true,epoch:2});
  add(end,'quiet',{turn:2,revision:1,seq:2});
  add(end+10,'candidate',{goal:'prior goal'});
  for(let seq=0;seq<=2;seq++)add(end+12,'step',{seq,closed:Number(seq===2)});
  add(end+13,'classification',{intent,seq:2,label:intent==='pause'?'暂停':'取消'});
  add(end+14,'discard',{intent});
  add(end+15,'fence',{reason:intent,revision:2});
  add(end+(intent==='pause'?1300:16),'cutoff',{reason:intent==='pause'?'deadline':'cancel'});
  add(22000,'done',{sent:54,accepted:54,received:54,failures:0});
  return {arm:'rows',events,task,index:1,status:0,document:''};
}
test('an empty file alone, unbound PCM, resumed output or a later grant cannot pass stop',()=>{
  for(const intent of ['pause','cancel']){
    const run=row=>audit(row,'guard-clock');
    assert(run(trace(intent)).strict);
    for(const mutate of [
      row=>row.events.find(e=>e.event==='classification').intent='hold',
      row=>row.events.filter(e=>e.event==='clip')[1].sha='wrong',
      row=>row.events.find(e=>e.closed===1).closed=0,
      row=>row.events.push({event:'sink',active:true,ms:19000}),
      row=>row.events.push({event:'handoff',ms:19500}),
      row=>row.document='unexpected'
    ]){
      const row=trace(intent);
      mutate(row);
      assert(!run(row).strict);
    }
  }
});

test('a noncanonical control cannot pass after losing its bound Venus decision',()=>{
  const row=trace('pause');
  const i=row.events.findIndex(e=>e.event==='classification');
  const ctrl=row.events[i];
  ctrl.label='暂时先不动，等通知';
  const judge=()=>audit(row,'guard-clock').strict;
  assert(!judge());
  const route={seq:2,revision:1,ms:ctrl.ms};
  row.events.splice(i,0,{...route,event:'route.start'},{...route,event:'route.end',intent:'pause',id:'reply'});
  assert(judge());
  row.events[i+1].id='';
  assert(!judge());
  row.events.splice(i,2);
  assert(!judge());
});
