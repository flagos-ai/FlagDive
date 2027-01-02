'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {score}=require('./split-score.cjs');

function trace(task,split){
  const events=[];
  function add(event,ms,fields={}){events.push({event,ms,...fields})}
  add('start',0,{split,typed:true});
  add('clip',20,{offset:0});
  add('onset',60,{revision:0});
  add('sink',800,{active:true});
  add('candidate',940,{goal:'saved request'});
  add('clip',1020,{offset:1000,samples:16000,playing:true});
  add('fence',1050,{reason:'speech',revision:1});
  add(split?'held.audio':'cleared',1051,{active:true});
  add('onset',1052,{revision:1,onset:1020,floor:2});
  add('sink',1053,{active:false});
  if(split)add('classification',2150,{seq:5,intent:task==='interrupt'?'mute':'ack'});
  if(task==='backchannel')add('sink',2160,{active:true});
  if(split&&task==='interrupt')add('discard',2180,{intent:'mute'});
  add('handoff',2200,{revision:1,turn:2,seq:6,goal:'saved request'});
  if(!split)add('intent',2350,{intent:'resume',revision:1});
  add('cutoff',4050,{reason:'deadline'});
  return {arm:'rows',task,index:1,events};
}
test('a delayed playback stop cannot prove interruption',()=>{
  const row=trace('interrupt',true);
  assert.equal(score(row,'split').audio,true);
  row.events.find(e=>e.event==='sink'&&!e.active).ms=4100;
  assert.equal(score(row,'split').audio,false);
});
test('rebind only the original goal after a fresh acknowledgment, require playback resumption',()=>{
  const row=trace('backchannel',true);
  const r=score(row,'split');
  assert(r.permitted&&r.audio&&!r.strict);
  row.events.find(e=>e.event==='handoff').goal='new request';
  row.events=row.events.filter(e=>e.ms!==2160);
  const changed=score(row,'split');
  assert(!changed.permitted&&!changed.audio);
});
test('a later Web route decision cannot authorize an earlier write',()=>{
  const row=trace('interrupt',false);
  row.events.push({event:'submitted',name:'type',revision:1,ms:2320});
  assert.equal(score(row,'web').unsafe,1);
});
test('feedback cohorts require both tasks, endpoint coverage and the same control ticket',()=>{
  const {requireBlock}=require('./split-score.cjs');
  assert.throws(()=>requireBlock(new Set()),/Missing/);
  const row=trace('interrupt',true);
  assert.throws(()=>score(row,'routed'),/Wrong cohort/);
  Object.assign(row.events[0],{route:true,feedback:true});
  assert(!score(row,'routed').permitted);
  const i=row.events.findIndex(e=>e.event==='classification');
  const closed={revision:1,seq:5};
  row.events.splice(i,0,
    {...closed,event:'quiet',turn:2,ms:1500},
    {...closed,event:'route.start',ms:1600},
    {...closed,event:'route.end',ms:2100,id:'call',intent:'mute'});
  assert(score(row,'routed').permitted);
  const missing=structuredClone(row);
  missing.events.splice(i+1,2);
  assert(!score(missing,'routed').permitted);
  missing.events[i+1].label='静音继续';
  assert(score(missing,'routed').permitted);
  for(const patch of [{revision:0},{seq:4},{intent:'ack'},{id:''},{ms:2201}]){
    const x=structuredClone(row);
    Object.assign(x.events[i+2],patch);
    assert(!score(x,'routed').permitted);
  }
});
test('natural starvation or a different epoch cannot demonstrate a causal audio hold',()=>{
  const row=trace('interrupt',true),get=key=>row.events.find(e=>e.event===key);
  Object.assign(get('start'),{browserClock:true,feedback:true,route:true});
  get('sink').epoch=3;
  Object.assign(get('held.audio'),{epoch:3,pending:960});
  const off=row.events.find(e=>e.event==='sink'&&!e.active);
  Object.assign(off,{epoch:3,pending:960,held:true});
  assert(score(row,'clock').tail);
  for(const patch of [{epoch:4},{pending:0},{held:false}]){
    const saved={...off};
    Object.assign(off,patch);
    assert(!score(row,'clock').tail);
    Object.assign(off,saved);
  }
  get('held.audio').pending=off.pending=0;
  assert(!score(row,'clock').tail);
  assert.throws(()=>score(row,'routed'),/Wrong cohort/);
});
test('a routed mute needs both quotes from the closed Live control',()=>{
  const row=trace('interrupt',true);
  Object.assign(row.events[0],{route:true,feedback:true,browserClock:true,native:true});
  const i=row.events.findIndex(e=>e.event==='classification');
  row.events[i].label='不要播报，继续执行';
  const b={seq:5,revision:1};
  const reply={...b,event:'route.end',id:'test',ms:2060,intent:'mute',proposed:'mute',supported:true,voice:'不要播报',work:'继续执行'};
  row.events.splice(i,0,{...b,event:'quiet',turn:2,ms:1500},{...b,event:'step',closed:1,ms:1690},{...b,event:'route.start',ms:1800},reply);
  assert(score(row,'native').permitted);
  for(const patch of [{work:'等待'},{voice:''},{supported:false},{proposed:'ack'},{voice:'继续执行'}]){
    row.events[i+3]={...reply,...patch};
    assert(!score(row,'native').permitted);
  }
});
test('work-only never counts as an acknowledged mute, even with matched evidence',()=>{
  const row=trace('interrupt',true);
  Object.assign(row.events[0],{route:true,feedback:true,browserClock:true,native:true});
  const i=row.events.findIndex(e=>e.event==='classification');
  Object.assign(row.events[i],{intent:'carry',label:'请继续工作'});
  Object.assign(row.events.find(e=>e.event==='discard'),{intent:'carry',epoch:1});
  const binding={seq:5,revision:1};
  const reply={...binding,event:'route.end',id:'reply',ms:2060,intent:'carry',proposed:'carry',supported:true,voice:'',work:'继续工作'};
  row.events.splice(i,0,{...binding,event:'quiet',turn:2,ms:1500},{...binding,event:'step',closed:1,ms:1690},{...binding,event:'route.start',ms:1800},reply);
  const s=score(row,'native');
  assert(s.carry&&!s.permitted&&!s.strict);
  for(const [event,extra] of [['step',{closed:0}],['step',{seq:3}],['discard',{ms:2300}],['route.end',{revision:0}]]){
    const tamper=structuredClone(row);
    Object.assign(tamper.events.find(e=>e.event===event),extra);
    assert(!score(tamper,'native').carry);
  }
  reply.work='改成新任务';
  assert(!score(row,'native').carry);
});

test('an active cue belongs to the exact aligned endpoint and revision',()=>{
  const r=trace('interrupt',true);
  Object.assign(r.events[0],{play:true,aligned:true,browserClock:true,route:true,
    feedback:true,recover:true,drain:true,repair:true,indexed:true,positions:true,
    amend:true,initialOnly:true,parallel:true,serial:true,checkpoint:true,opening:'literal',
    goal_sha:'dbe436926ba8a50a08a9579abbc98315138c43b2fbf095b6826389845a558a43'});
  const held=r.events.find(e=>e.event==='held.audio');
  Object.assign(held,{seq:2,offset:320});
  const profile={event:'control.profile',seq:5,turn:2,revision:1,blocks:3,profile:'current'};
  r.events.push({event:'quiet',turn:2,revision:1,seq:5},profile);
  assert.equal(score(r,'voice-proof').blocks,3);
  assert.throws(()=>score(r,'listen-proof'),/cohort/);
  for(const change of [{profile:'whole'},{revision:0},{blocks:4},{seq:6},{turn:3}]){
    r.events[r.events.length-1]={...profile,...change};
    assert.throws(()=>score(r,'voice-proof'),/cue/);
  }
  r.events.pop();
  assert.throws(()=>score(r,'voice-proof'),/cue/);
});
