'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {EarlyFocus,QuickActions,quickTools,verifiedNumber}=require('../../FlagDive/solo/early.cjs');

function fake(){
  const events=[];
  const recognizer={begin(){},input(){},finish(){},close(){}};
  const early=new EarlyFocus({note(){},allowed:['TextEdit','Preview'],recognizer,enabled:()=>true,
    focus:app=>events.push(app),cancel:why=>events.push(why)});
  return {events,early};
}
test('only stable, allowed, in-speech intent can switch once',()=>{
  const {early,events}=fake();
  early.input(Buffer.alloc(640),false);
  early.accept('candidate',{app:'preview'});
  early.accept('intent',{app:'calculator'});
  assert.deepEqual(events,[]);
  early.accept('intent',{app:'preview'});
  early.accept('intent',{app:'preview'});
  assert.deepEqual(events,['Preview']);
  early.accept('withdraw',{app:'preview'});
  early.accept('intent',{app:'preview'});
  assert.deepEqual(events,['Preview','withdraw']);
});
test('last PCM prevents speculative focus, but stop is still valid',()=>{
  const {early,events}=fake();
  early.input(Buffer.alloc(640),true);
  early.accept('intent',{app:'preview'});
  early.accept('voice_stop');early.accept('voice_stop');
  assert.deepEqual(events,['voice_stop']);
});
test('same tool declarations for every turn, with no planner',()=>{
  assert.deepEqual(quickTools().map(x=>x.name),['save_text','calculate_and_save','switch_app']);
});
test('only accept a confirmed matching expression and complete numeric display',()=>{
  const s={expression:'26 × 120',display:'3,120'};
  assert.equal(verifiedNumber('C26*120=',s),'3120');
  assert.equal(verifiedNumber('C26*100=',s),null);
  for(const display of ['3,1','NaN','1e+99','错误','',null])
    assert.equal(verifiedNumber('26*120=',{...s,display}),null);
});
function driver(app,canWrite=true){
  const saves=[];
  const target={check(){},note(){},count:0,allowed:[app,'TextEdit'],seenSource:true,
    canWrite:()=>canWrite,focus(){throw Error('unexpected switch')},
    current:async()=>({app,display:'3,120',expression:'26 × 120'}),
    compute:async seq=>({ok:seq==='C26*120='}),save:async text=>{saves.push(text);return {ok:true}}};
  return {saves,call:(name,args)=>QuickActions.prototype.call.call(target,name,args,{})};
}
test('no write while speaking, without the source, or from a mismatched tool',async()=>{
  for(const d of [driver('Preview',false),driver('Calculator')]){
    assert.equal((await d.call('save_text',{text:'content'})).ok,false);
    assert.deepEqual(d.saves,[]);
  }
  const p=driver('Preview');
  for(const [name,args] of [['switch_app',{app:'TextEdit'}],['save_text',{text:'x',extra:1}],
    ['calculate_and_save',{keys:'1+1='}],['delegate_task',{}]])
    assert.equal((await p.call(name,args)).ok,false);
  assert.deepEqual(p.saves,[]);
  assert.ok((await p.call('save_text',{text:'content'})).ok);
  assert.deepEqual(p.saves,['content']);
});
test('calculation requires explicit model call and a verified actual display',async()=>{
  const d=driver('Calculator');
  assert.equal((await d.call('calculate_and_save',{keys:'cmd+a'})).ok,false);
  assert.deepEqual(d.saves,[]);
  assert.ok((await d.call('calculate_and_save',{keys:'26*120='})).ok);
  assert.deepEqual(d.saves,['3120']);
});
