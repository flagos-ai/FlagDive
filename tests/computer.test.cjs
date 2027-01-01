'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createComputer}=require('../FlagDive/plugins/computer/index.cjs');
async function fixture(guard){
  const log=[];
  const state={text:'start',window:'7',allow:true};
  const pc=await createComputer({root:'/lab',guard:()=>guard?.(log),targets:{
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
test('a parent revoked during foreground observation blocks the following AX write',async()=>{
  let blocked=false;
  const {call,log,state}=await fixture(actions=>{
    if(actions.includes('observe')){
      blocked=true;
      throw Error('Order revoked');
    }
  });
  await call('focus');
  await assert.rejects(call('type',{id:'text',text:'one'}),/paused/);
  assert.equal(blocked,true);
  assert.deepEqual(log,['focus','observe']);
  assert.equal(state.text,'start');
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
test('a readback cannot grant permission to overwrite unexpected user text',async()=>{
  let text='',writes=0;
  const pc=await createComputer({root:'/lab',targets:{draft:{app:'editor',path:'/lab/draft.txt',write:true,initial:''}},
    invoke:async(_,r)=>{
      if(r.action==='type'){text=r.text;writes++}
      return {...r,pid:7,window:'w',ok:true,front:true,text,elements:[{id:'e',role:'editor',editable:true,text}]};
    }});
  let id=0;
  const call=(name,extra={})=>pc.dispatch({model:'test',id:String(++id),generation:pc.generation,name,args:{target:'draft',...extra}});
  await call('observe');
  text='changed by hand';
  await assert.rejects(call('readback'),/Destination changed/);
  await assert.rejects(call('type',{id:'e',text:'stale'}));
  assert.equal(writes,0);
});
test('phase one CLI refuses delegation before opening fixtures',()=>{
  const {spawnSync}=require('node:child_process');
  const {resolve}=require('node:path');
  const result=spawnSync(process.execPath,[resolve(__dirname,'../scripts/smoke-computer.cjs'),'--planner'],
    {encoding:'utf8',env:{...process.env,FLAGDIVE_M4_LOCAL_VERIFIED:'1'}});
  assert.equal(result.status,1);
  assert.match(result.stderr,/Unknown option.*planner/);
});
test('scoped selection uses adjacent context and never grants type or whole-document writes',async()=>{
  let value='📂 甲：待定，乙：待定。',writes=0;
  const pc=await createComputer({root:'/lab',targets:{doc:{app:'editor',path:'/lab/file',replace:true,initial:value}},
    async invoke(_,r){
      if(r.action==='replace'){
        assert.equal(r.prefix,'乙：');assert.equal(r.suffix,'。');
        value='📂 甲：待定，乙：好。';writes++;
      }
      return {...r,pid:2,window:'w',front:true,ok:true,text:value,elements:[
        {id:'e',role:'editor',text:value,editable:true,replaceable:true}]};
    }});
  let id=0;
  const call=(name,extra={})=>pc.dispatch({model:'test',id:String(++id),generation:pc.generation,name,args:{target:'doc',...extra}});
  assert.ok(!pc.declarations.some(t=>t.name==='type'));
  await call('focus');
  const change={id:'e',find:'待定',text:'好'};
  for(const fields of [{},{prefix:'不存在'},{find:value},{text:'\ud800'}])
    await assert.rejects(call('replace',{...change,...fields}));
  assert.equal(writes,0);
  assert.equal((await call('replace',{...change,prefix:'乙：',suffix:'。'})).text,'📂 甲：待定，乙：好。');
  assert.equal(writes,1);
});
test('focus never reactivates a target after an external foreground switch',async()=>{
  let front=true,activated=0;
  const pc=await createComputer({root:'/lab',targets:{doc:{app:'editor',path:'/lab/file'}},
    async invoke(_,r){
      if(r.action==='focus')activated++;
      return {...r,pid:2,window:'w',front,ok:true,elements:[]};
    }});
  const call=(id,name)=>pc.dispatch({id,name,model:'test',generation:pc.generation,args:{target:'doc'}});
  await call('1','observe');front=false;
  await assert.rejects(call('2','focus'),/Foreground changed/);
  assert.equal(activated,0);
});

test('a thumbnail source can be revalidated after sibling focus, never after posting a write',async t=>{
  const opener=require('../FlagDive/plugins/computer/text-source.cjs');
  const pin={app:'com.apple.TextEdit',path:'/lab/inputs/source.txt',pid:31,window:'35',text:'original'};
  t.mock.method(opener,'openText',async()=>({pin,view:{front:true}}));
  for(const drift of ['none','source','window','destination','permission','unrelated','still-hidden']){
    const log=[];
    let thumbnail=false,restored=false;
    const pc=await createComputer({root:'/lab',targets:{
      finder:{app:'com.apple.finder',path:'/lab/inputs',openText:['source.txt']},
      web:{app:'browser',path:'/lab/web'},
      draft:{app:pin.app,pin:{pid:31,number:36},path:'/lab/draft',write:true,initial:''}
    },async invoke(_,r){
      const kind=r.path.split('/').pop();
      log.push([kind,r.action]);
      if(r.path===pin.path){
        if(thumbnail||restored&&drift==='still-hidden')throw Error(drift==='permission'?'AX permission':'AX hidden');
        return {...pin,ok:true,text:restored&&drift==='source'?'changed':pin.text,front:!restored};
      }
      if(kind==='web'&&r.action==='focus')thumbnail=true;
      if(kind==='draft'&&r.action==='focus'){thumbnail=false;restored=true}
      const text=kind==='inputs'?'source.txt':kind==='draft'&&r.action==='readback'&&drift==='destination'?'manual':'';
      return {...r,pid:31,ok:true,window:kind==='draft'&&drift==='window'?'37':'36',front:true,text,
        elements:[{id:'x',role:'AXRow',text}]};
    }});
    let n=0;
    const call=(name,target,args={})=>pc.dispatch({id:String(++n),name,args:{target,...args},generation:pc.generation,model:'test'});
    await call('observe','finder');
    await call('open_text','finder',{id:'x'});
    await call('focus','web');
    const pending=call('focus',drift==='unrelated'?'finder':'draft');
    if(drift==='none'){
      assert.equal((await pending).text,'');
      assert.deepEqual(log.slice(-3),[['draft','focus'],['source.txt','readback'],['draft','readback']]);
    }else await assert.rejects(pending);
    assert.equal(log.filter(([,action])=>action==='type').length,0);
    if(['permission','unrelated'].includes(drift))assert.equal(log.filter(([,a])=>a==='focus').length,1);
  }
});
