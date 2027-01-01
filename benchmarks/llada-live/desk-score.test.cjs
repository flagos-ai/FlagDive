'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {score}=require('./desk-score.cjs');

const sha=value=>createHash('sha256').update(value).digest('hex');
const pcm=Buffer.alloc(32000);
function fixture(){
  const events=[{event:'start',ms:10,sha:sha(pcm),samples:16000}];
  function action(id,ms,name,extra){
    const row={id,name};
    events.push({...row,event:'tool_call',ms},{...row,event:'pi.before',ms:ms+2,permitted:true},
      {...row,event:'device',ms:ms+10,hash:sha('target'),...extra},
      {...row,event:'pi.outcome',ms:ms+12,isError:false},{...row,event:'tool.applied',ms:ms+100});
  }
  action('a',1100,'switch_app',{changed:true,status:'visible'});
  action('b',2200,'type',{changed:false,status:'saved'});
  action('c',3400,'finish',{changed:false,status:'observed'});
  events.push({event:'cutoff',ms:4500,reason:'finish'},{event:'drained',accepted:50,units:5},
    {event:'session.done',samples:80000,unapplied:0,unconfirmed:0},
    {event:'done',ms:5100,units:5,frames:50,accepted:50,errors:0});
  return {arm:'A',index:1,events,document:'target',status:0};
}
test('desktop score uses disk, Pi and the original PCM clock',()=>{
  const row=score(fixture(),'target',pcm);
  assert.equal(row.completed,true);
  assert.equal(row.first_effect_ms,100);
  assert.equal(row.save_ms,1200);
});
test('desktop judge rejects stale, incomplete or unbound effects',()=>{
  for(const tweak of [
    x=>x.document='target\n',
    x=>x.events.find(e=>e.event==='cutoff').ms=1800,
    x=>x.events.find(e=>e.event==='pi.before').permitted=false,
    x=>x.events.find(e=>e.event==='done').accepted=0,
    x=>x.events.find(e=>e.event==='start').sha='wrong',
    x=>x.events=x.events.filter(e=>e.name!=='finish'),
    x=>x.events=x.events.filter(e=>e.name!=='type'),
    x=>x.events.find(e=>e.event==='device'&&e.name==='finish').hash=sha('wrong')
  ]){
    const x=fixture();
    tweak(x);
    assert.equal(score(x,'target',pcm).completed,false);
  }
});

test('no success without a bound finish, acknowledgement and cutoff',()=>{
  for(const tweak of [
    x=>x.events=x.events.filter(e=>e.event!=='cutoff'),
    x=>x.events.find(e=>e.event==='session.done').unapplied=1,
    x=>x.events.find(e=>e.event==='session.done').samples=0,
    x=>x.events.find(e=>e.event==='session.done').unconfirmed=1,
    x=>x.events.find(e=>e.event==='tool.applied').ms=1,
    x=>x.events.find(e=>e.event==='cutoff').reason='deadline',
    x=>x.events.find(e=>e.event==='cutoff').ms=3300,
    x=>x.events.find(e=>e.event==='device'&&e.name==='finish').ms=2210,
    ...['tool_call','pi.before','pi.outcome','tool.applied'].flatMap(event=>
      ['finish','type'].map(name=>x=>x.events=x.events.filter(e=>e.event!==event||e.name!==name)))
  ]){
    const x=fixture();
    tweak(x);
    assert.equal(score(x,'target',pcm).completed,false);
  }
});
