'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DocumentTask}=require('../FlagDive/solo/task.cjs');

function setup(){
  const log=[];
  const task=new DocumentTask(d=>log.push(d));
  const event=(event,ms,fields={})=>task.observe({event,ms,...fields});
  event('voice_fed',1000);
  return {task,event,log};
}
test('a spoken promise never completes a task, one reminder and a finite deadline',()=>{
  const {event,task}=setup();
  event('text',2000);
  event('reminder_start',5200);
  event('reminder_start',9000);
  assert.equal(task.recoveries,1);
  task.tick(18999);
  assert.equal(task.phase,'recovering');
  task.tick(19000);
  assert.equal(task.reason,'speech_without_write');
  assert.equal(task.begin('late','save_table',19005),false);
});
test('an unrelated tool receipt cannot confirm a verified file',()=>{
  const {event,task}=setup();
  assert.ok(task.begin('old','switch_app',1100));
  event('tool_result',1300,{id:'old',result:{ok:true}});
  assert.ok(task.begin('write','save_table',1600));
  event('typed',2400);
  event('key',2750,{keys:'cmd+s'});
  event('save_verified',2800);
  event('tool_result',2900,{id:'write',result:{ok:true}});
  assert.equal(task.begin('again','save_table',3000),false);
  event('tool.applied',3200,{id:'old'});
  assert.equal(task.phase,'awaiting_receipt');
  event('tool.applied',3500,{id:'write'});
  assert.equal(task.phase,'complete');
  assert.equal(task.canAct,false);
});
test('unverified writes are terminal even with an optimistic result',()=>{
  const {task,event}=setup();
  task.begin('a','calculate_and_save',1100);
  event('typed',1200);
  event('tool_result',1300,{id:'a',result:{ok:true}});
  assert.equal(task.reason,'unverified_write');
  assert.equal(task.begin('b','calculate_and_save',1500),false);
});
test('no retry after cancellation or a missing receipt',()=>{
  const {task,event}=setup();
  task.begin('a','calculate_and_save',1100);
  event('typed',1200);
  event('key',1250,{keys:'cmd+s'});
  event('save_verified',1350);
  event('tool_result',1400,{id:'a',result:{ok:true}});
  task.tick(9400);
  assert.equal(task.reason,'missing_receipt');
  assert.equal(task.canAct,false);
  const other=setup();
  other.event('stop',1400);
  assert.equal(other.task.canAct,false);
});
test('an active action is never retried or interrupted by the idle deadline',()=>{
  const {task,event}=setup();
  task.begin('c','save_table',17000);
  task.tick(19999,true);
  assert.equal(task.phase,'executing');
  event('tool_result',21000,{id:'c',result:{ok:false}});
  task.tick(21010);
  assert.equal(task.phase,'failed');
});
