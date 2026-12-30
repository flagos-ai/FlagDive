'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createComputer}=require('../FlagDive/plugins/computer/index.cjs');
async function fixture(){
  const log=[];
  const state={text:'start',window:'7',allow:true};
  const pc=await createComputer({root:'/lab',targets:{
    doc:{path:'/lab/demo.txt',app:'editor',write:true,click:true},
    src:{path:'/lab/page.html',app:'browser'}},
    async invoke(root,r){
      log.push(r.action);
      if(r.action==='type'&&state.allow)state.text=r.text;
      return {app:r.app,path:r.path,ok:true,pid:4,window:state.window,front:true,text:state.text,
        elements:[{id:'text',role:'editor',text:state.text,editable:true}]};
    }});
  let serial=0;
  const call=(name,fields={},generation=pc.generation)=>pc.dispatch({id:String(++serial),name,
    args:{target:'doc',...fields},generation,model:'test'});
  return {log,state,pc,call};
}
test('generic Pi actions are pinned to an observed writable element and read back independently',async()=>{
  const {call,log}=await fixture();
  await assert.rejects(call('type',{id:'text',text:'one'}));
  const r=await call('focus');
  assert.equal(Object.hasOwn(r,'path'),false);
  const result=await call('type',{id:'text',text:'one'});
  assert.equal(result.text,'one');
  assert.deepEqual(log,['focus','observe','type','readback']);
});
test('untrusted paths and undeclared targets never reach AX',async()=>{
  const {call,log}=await fixture();
  await assert.rejects(call('focus',{path:'/other'}));
  await assert.rejects(call('focus',{target:'missing'}));
  assert.deepEqual(log,[]);
  await call('observe',{target:'src'});
  await assert.rejects(call('type',{target:'src',id:'text',text:'no'}));
  assert.deepEqual(log,['observe']);
});
test('reject changed content, drift, retired commands and unverified writes without retrying',async()=>{
  for(const modify of [s=>s.text='changed',s=>s.window='9',s=>s.allow=false]){
    const {call,state,pc,log}=await fixture();
    await call('focus');
    const gen=pc.generation;
    modify(state);
    await assert.rejects(call('type',{id:'text',text:'one'}));
    assert.equal(log.filter(x=>x==='type').length,state.allow?0:1);
    pc.takeover();
    assert.throws(()=>call('focus',{},gen));
    if(!state.allow){
      await call('observe');
      await assert.rejects(call('type',{id:'text',text:'one'}),/Takeover/);
    }
  }
});
