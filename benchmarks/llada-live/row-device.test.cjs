'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {editor,hash,tools}=require('./row-device.cjs');
const {control}=require('./rows.cjs');

async function setup(){
  const {createRuntime}=await import('../../FlagDive/pi/runtime.mjs');
  const notes=[],writes=[],progress=[];
  const emit=(event,data)=>notes.push({event,...data});
  const runtime=createRuntime({plugins:[{id:'rows',label:'Test',tools:()=>tools}],note:emit});
  const ctl=new AbortController();
  let document='',frame=0;
  const desk={frame:()=>({frame:frame++}),issue:async(name,data)=>{
    if(name==='type'){document=data.text;writes.push(document)}
    return {name,app:'editor',hash:hash(document),status:name==='type'?'saved':'observed'};
  }};
  const driver=editor({desk,runtime,emit,model:'unit',verified:n=>progress.push(n)});
  const dispatch=driver.bind({signal:ctl.signal,task_id:'test',revision:0});
  let i=0;
  const edit=(line,text)=>dispatch({id:'test'+ ++i,name:'type',args:{line,text}},()=>ctl.signal.throwIfAborted());
  return {desk,writes,progress,edit,notes,ctl};
}
test('only registered single row edits through Pi, no skipped lines or multiline escapes',async()=>{
  const {edit,progress,writes}=await setup();
  await assert.rejects(edit(2,'x'));
  await assert.rejects(edit(1,'two\nlines'));
  await assert.rejects(edit('1','x'));
  await edit(1,'x');await edit(2,'y');await edit(1,'z');
  assert.deepEqual(writes,['x','x\ny','z\ny']);
  assert.deepEqual(progress,[1,2,2]);
});
test('a late write is read back but cannot trigger another action',async()=>{
  const {desk,edit,writes,progress,ctl,notes}=await setup();
  const issue=desk.issue;
  desk.issue=async(name,args)=>{
    const res=await issue(name,args);
    if(name==='type')ctl.abort();
    return res;
  };
  await assert.rejects(edit(1,'x'));
  await assert.rejects(edit(2,'y'));
  assert.deepEqual(progress,[]);
  assert.deepEqual(writes,['x']);
  assert.equal(notes.filter(e=>e.event==='verified').length,1);
});
test('operator takeover on disk between edits stops before submission',async()=>{
  const {desk,edit,writes}=await setup();
  await edit(1,'x');
  await desk.issue('type',{text:'other'});
  await assert.rejects(edit(1,'y'),/takeover/);
  assert.deepEqual(writes,['x','other']);
});
test('restrictive controls refuse to authorize a write from free speech',()=>{
  assert.equal(control('取消当前任务，保留内容。'),'cancel');
  assert.equal(control('暂停执行'),'pause');
  assert.equal(control('把“取消操作”写在第一行'),null);
  assert.equal(control('取消选中，然后编辑'),null);
});
