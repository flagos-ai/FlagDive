'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');
const {session}=require('../FlagDive/solo/interactive.cjs');

// Exercise the real session gate without opening a socket or starting the media pump.
function fixture(t,{reference=true}={}){
  const controller=new AbortController(),closed=Promise.withResolvers();
  const checked=Promise.withResolvers(),reply=Promise.withResolvers();
  const events=[],actions=[],responses=[];
  let voice,ended=false;
  t.mock.method(Realtime.prototype,'connect',function(){
    voice=this;
    this.state='ready';
    this.transport();
    this.respond=(id,result)=>{
      responses.push({id,result});
      if(id==='first')reply.resolve(result);
    };
  });
  const host={
    pages:[],preview:{},limits:()=>({}),stopping:()=>false,
    link:{open:({shown})=>shown({app:'Keynote',id:1,captured:performance.now()}),
      retire:gen=>actions.push('retire:'+gen)},
    referenced:()=>reference,ended:()=>ended,
    permitted:units=>{
      if(ended)checked.resolve(units);
      return units>=2;
    },
    arm:()=>actions.push('arm')
  };
  const plugin={
    app:'Keynote',scope:'live-presentation',parseEdit:()=>({edits:[{kind:'insert'}]}),
    perform:async()=>{actions.push('write');return {ok:true}}
  };
  const pi={createRuntime:()=>({declarations:[],dispatch:({execute,args})=>execute(args)})};
  session({host,plugin,pi,gen:4,driver:{},signal:controller.signal,done:closed.resolve,
    note:(type,data)=>events.push({type,...data})});
  t.after(()=>controller.abort());
  return {actions,events,responses,checked:checked.promise,reply:reply.promise,
    call:(id='first')=>voice.onCall(id,'add_slide',{}),
    end:()=>{ended=true},processed:()=>voice.emit('unit.done',{index:1}),
    abort:()=>{controller.abort();return closed.promise}};
}

test('an early referenced call waits for both clip end and processed speech, then runs once',
  {timeout:2000},async t=>{
    const f=fixture(t);
    f.call();
    assert.deepEqual(f.events.filter(e=>e.type==='intent.wait'),
      [{type:'intent.wait',generation:4,id:'first'}]);
    f.call('duplicate');
    assert.equal(f.responses[0].id,'duplicate');
    assert.equal(f.responses[0].result.ok,false);
    f.end();
    assert.equal(await f.checked,0);
    assert.deepEqual(f.actions,[]);
    f.processed();
    assert.deepEqual(await f.reply,{ok:true});
    assert.deepEqual(f.actions,['arm','write']);
    assert.equal(f.events.filter(e=>e.type==='intent').length,1);
  });

test('retiring a held call at clip end prevents even a newly eligible write or late reply',
  {timeout:2000},async t=>{
    const f=fixture(t);
    f.processed();
    f.call();
    assert.ok(f.events.some(e=>e.type==='intent.wait'));
    f.end();
    assert.equal((await f.abort()).interrupted,true);
    assert.deepEqual(f.actions,['retire:4']);
    assert.deepEqual(f.responses,[]);
    assert.ok(f.events.some(e=>e.type==='retired'&&e.id==='first'));
    assert.ok(!f.events.some(e=>e.type==='intent'));
  });

test('an unreferenced early call is denied immediately and cannot become a pending edit',t=>{
  const f=fixture(t,{reference:false});
  f.call();
  assert.equal(f.responses[0].result.ok,false);
  assert.deepEqual(f.actions,[]);
  assert.ok(!f.events.some(e=>e.type==='intent.wait'));
});
