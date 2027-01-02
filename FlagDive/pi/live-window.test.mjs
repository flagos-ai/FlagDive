import test from 'node:test';
import assert from 'node:assert/strict';
import {speechFloor,progressQuestion} from '../solo/speech-floor.cjs';
import {runWindowBatch} from './live-window.mjs';

test('only complete read-only progress questions release the floor',()=>{
  for(const value of ['进展怎么样？','现在进行到哪步了？','已经完成几项了？'])
    assert.equal(progressQuestion(value),true,value);
  for(const value of ['做到哪了，先别保存','取消','再改一次','进度如何？然后停下','可能是这样',''])
    assert.equal(progressQuestion(value),false,value);
});

test('write admission is gated before classifying speech and released only after silence',async()=>{
  let progress=0,interrupts=0,now=1;
  const floor=speechFloor({note(){},now:()=>now,progress(){progress++},interrupt(){interrupts++}});
  floor.begin(0);
  let ready=false;
  const p=floor.wait(()=>{}).then(()=>{ready=true});
  floor.hear('现在完成几项了');floor.tick(true);
  await Promise.resolve();
  assert.equal(ready,false);
  floor.tick(false);now+=460;floor.tick(false);await p;
  assert.equal(progress,1);
  floor.begin(now);
  floor.hear('现在完成几项了，暂停');floor.tick(true);
  assert.equal(interrupts,1);
  floor.begin(now);now+=3201;floor.tick(true);
  assert.equal(interrupts,2);
});

test('window batch refuses stale writes during a held admission',async()=>{
  const a=new AbortController(),start=Promise.withResolvers(),finish=Promise.withResolvers();
  const notes=[];
  let writes=0;
  const p=runWindowBatch({signal:a.signal,guard:()=>a.signal.throwIfAborted(),bind(){},
    note:(_,m)=>notes.push(m.state),verify:()=>true,
    run:async guard=>{start.resolve();await finish.promise;guard();writes++}});
  await start.promise;a.abort();finish.resolve();
  await assert.rejects(p);
  assert.equal(writes,0);
  assert.deepEqual(notes,['dispatched','unknown']);
});
test('window batch needs independent confirmation and releases its owner on failure',async()=>{
  const opts={signal:new AbortController().signal,guard(){},bind(){},note(){},run:async()=>({ok:true})};
  await assert.rejects(runWindowBatch({...opts,verify:()=>false}));
  assert.deepEqual(await runWindowBatch({...opts,verify:()=>true}),{ok:true});
});

test('delayed recognizer partials cannot release a hold on an unfinished clause',()=>{
  let now=0,result;
  const f=speechFloor({note(){},now:()=>now,progress(){result=true},interrupt(){result=false}});
  f.begin(now);f.hear('进');f.tick(false);
  now=300;f.hear('进展如何');f.tick(false);
  now=451;f.tick(false);assert.equal(result,undefined);
  now=460;f.hear('进展如何，暂停');f.tick(false);assert.equal(result,false);
});
