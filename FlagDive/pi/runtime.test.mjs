import assert from 'node:assert/strict';
import test from 'node:test';
import {createRuntime,loadPlugin} from './runtime.mjs';
import computerGuards from '../plugins/computer/guards.cjs';

// Exercise the installed Pi Core with a memory-only tool. No model, app or
// timing assumptions are needed to test the session's dispatch boundary.
const plugin={
  id:'counter',label:'Counter',
  tools:()=>[{
    name:'count',description:'Count items',
    parameters:{type:'object',properties:{n:{type:'integer',minimum:1}},
      required:['n'],additionalProperties:false}
  }]
};
function fixture(){
  const events=[],writes=[];
  const runtime=createRuntime({plugins:[plugin],note:(type,data)=>events.push({type,...data})});
  const call=(options={})=>runtime.dispatch({
    id:'first',name:'count',args:{n:2},model:'test',signal:new AbortController().signal,
    execute:async({n},update)=>{writes.push(n);update({count:n});return {ok:true}},
    ...options
  });
  return {call,writes,events,types:()=>events.map(e=>e.type)};
}

test('only explicitly enabled plugins contribute tools to a session',async()=>{
  const keynote=await loadPlugin('keynote');
  const enabled=createRuntime({plugins:[keynote],brief:'test'});
  assert.deepEqual(enabled.declarations,keynote.tools('test'));
  assert.equal(enabled.declarations.length,1);
  const disabled=createRuntime();
  assert.deepEqual(disabled.declarations,[]);
  await assert.rejects(disabled.dispatch({name:enabled.declarations[0].name}),/disabled/);
  await assert.rejects(loadPlugin('../keynote'),/Unavailable/);
  assert.throws(()=>createRuntime({plugins:[plugin,plugin]}),/Ambiguous/);
});

test('a valid call executes once with correlated Pi events',async()=>{
  const {call,writes,events,types}=fixture();
  assert.deepEqual(await call(),{ok:true});
  assert.deepEqual(writes,[2]);
  assert.deepEqual(types(),['pi.dispatch','pi.before','pi.update','pi.after','pi.outcome']);
  assert(events.every(e=>e.id==='first'));
  assert.equal(events[0].plugin,'counter');
  assert.equal(events[1].permitted,true);
  assert.equal(events[2].count,2);
  assert.equal(events[3].isError,false);
  assert.equal(events[4].isError,false);
});

test('invalid schema inputs fail before the permission hook or executor',async()=>{
  for(const args of [{},{n:0},{n:1,extra:true}]){
    const {call,writes,events,types}=fixture();
    await assert.rejects(call({args}),/validation/);
    assert.deepEqual(types(),['pi.dispatch','pi.outcome']);
    assert.equal(events.at(-1).isError,true);
    assert.deepEqual(writes,[]);
  }
});

test('Pi string-to-integer coercion is blocked without changing the wire arguments',async()=>{
  const {call,writes,events,types}=fixture(),args={n:'2'};
  await assert.rejects(call({args}),/permission/);
  assert.deepEqual(args,{n:'2'});
  assert.deepEqual(types(),['pi.dispatch','pi.before','pi.outcome']);
  assert.equal(events[1].permitted,false);
  assert.equal(events[2].isError,true);
  assert.deepEqual(writes,[]);
  await call({id:'corrected'});
  assert.deepEqual(writes,[2]);
});

test('overlapping calls are rejected and executor failures release the slot',async()=>{
  const {call,writes,events}=fixture();
  const gate=Promise.withResolvers(),failure=Error('lost reply');
  const active=call({execute:()=>gate.promise});
  await assert.rejects(call({id:'overlap'}),/in progress/);
  gate.reject(failure);
  await assert.rejects(active,e=>e===failure);
  assert.deepEqual(events.slice(-2).map(e=>[e.type,e.isError]),[['pi.after',true],['pi.outcome',true]]);
  await call({id:'next'});
  assert.deepEqual(writes,[2]);
});

test('cancellation before dispatch skips hooks and writes',async()=>{
  const {call,writes,events,types}=fixture();
  await assert.rejects(call({signal:AbortSignal.abort(Error('stopped'))}),/stopped/);
  assert.deepEqual(types(),['pi.dispatch','pi.outcome']);
  assert.equal(events.at(-1).isError,true);
  assert.deepEqual(writes,[]);
});

test('cooperative cancellation stops a second write and permits a new generation',async()=>{
  const {call,writes,events}=fixture();
  const controller=new AbortController(),{signal}=controller;
  const started=Promise.withResolvers(),resume=Promise.withResolvers();
  const active=call({signal,execute:async()=>{
    writes.push(1);
    started.resolve();
    await resume.promise;
    signal.throwIfAborted();
    writes.push(99);
  }});
  await started.promise;
  controller.abort(Error('takeover'));
  resume.resolve();
  await assert.rejects(active,/takeover/);
  assert.equal(events.at(-1).isError,true);
  await call({id:'next'});
  assert.deepEqual(writes,[1,2]);
});

test('a late success after cancellation cannot complete the original task',async()=>{
  const {call,writes}=fixture();
  const controller=new AbortController();
  await assert.rejects(call({signal:controller.signal,execute:async()=>{
    writes.push(1);
    controller.abort(Error('stopped after submission'));
    return {ok:true};
  }}),/stopped after submission/);
  assert.deepEqual(writes,[1]);
});

test('preflight denials belong to the current check and cannot be overridden on the wire',async()=>{
  const {call,writes,events}=fixture();
  const preflight=()=>computerGuards.barriers({fresh:false,retired:true});
  await assert.rejects(call({preflight,args:{n:2,_override_reason:'safe'}}),/validation/);
  await assert.rejects(call({id:'second',preflight}),/retired_action/);
  assert.deepEqual(events.filter(e=>e.type==='guard.denied'),
    [{type:'guard.denied',id:'second',action:'escalate',owner:'generation',reason:'retired_action'}]);
  await assert.rejects(call({id:'third',preflight:()=>computerGuards.barriers({fresh:true,unseen:true})}),/await_fresh_view/);
  assert.deepEqual(writes,[]);
  await call({id:'fourth',preflight:()=>computerGuards.barriers({fresh:true})});
  assert.deepEqual(writes,[2]);
});

test('a delayed lookup cannot authorize a write after a window switch and return',async()=>{
  const {call,writes}=fixture();
  let revision=7;
  const lookup=Promise.withResolvers(),started=Promise.withResolvers();
  const active=call({preflight:()=>computerGuards.barriers({fresh:true,retired:revision!==7}),
    execute:async({n},_,authorize)=>{
      started.resolve();
      await lookup.promise;
      authorize();
      writes.push(n);
    }});
  await started.promise;
  revision+=2;
  lookup.resolve();
  await assert.rejects(active,/retired_action/);
  assert.deepEqual(writes,[]);
});
