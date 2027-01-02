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
  return {desk,writes,progress,edit,notes,ctl,driver};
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
test('a rapid proposal rejection waits past the rejected frame',async()=>{
  const {driver,desk}=await setup();
  const pending=[5,5,6];
  desk.frame=()=>({frame:pending.shift()});
  assert.equal((await driver.frame(5)).frame,6);
  assert.equal(pending.length,0);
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

test('inline edits require an explicit current revision after Pi validation and disk check',async()=>{
  const {Authority,observe,inlineTools}=require('./ab-state.cjs');
  const {createRuntime}=await import('../../FlagDive/pi/runtime.mjs');
  const schema=inlineTools([...tools,observe]);
  const state=new Authority(),events=[];
  const emit=(name,data)=>events.push([name,data]);
  const runtime=createRuntime({plugins:[{id:'inline',label:'x',tools:()=>schema}],note:emit});
  const controller=new AbortController();
  const check=()=>controller.signal.throwIfAborted();
  let text='',n=0,frame=0;
  const desk={frame:()=>({frame:++frame}),issue:async(name,args)=>{
    if(name==='type')text=args.text;
    return {status:name==='type'?'saved':'observed',app:'editor',hash:hash(text)};
  }};
  const device=editor({desk,runtime,emit,model:'unit',verified:()=>{}});
  const send=async args=>{
    const revision=state.revision,id=String(++n);
    const write=device.bind({task_id:'x',signal:controller.signal,revision});
    const result=await write({id,name:'type',args},check,revision?input=>{
      assert(state.inline(revision,input));
      assert(state.authorize({intent:'revise',line:input.line},revision));
      emit('grant',{id});
    }:undefined);
    state.verified(revision,result.line,result.lines);
  };
  await send({line:1,text:'apple'});
  await send({line:2,text:'plum'});
  state.onset();
  const candidate={line:1,text:'lime',revise_at:1};
  for(const edit of [{line:1,text:'pear'},{...candidate,revise_at:0},{...candidate,revise_at:'1'},
    {...candidate,line:3},{...candidate,text:'apple'}]){
    await assert.rejects(send(edit));
    assert.equal(text,'apple\nplum');
    assert.equal(state.phase,'held');
  }
  await send(candidate);
  assert.equal(text,'lime\nplum');
  assert(state.permits(1,'type',{line:3}));
  const sequence=events.filter(([,data])=>data.id===String(n)).map(([name])=>name);
  assert(sequence.indexOf('pi.before')<sequence.indexOf('grant'));
  assert(sequence.indexOf('grant')<sequence.indexOf('submitted'));
  assert(sequence.indexOf('submitted')<sequence.indexOf('verified'));
  state.authorize({intent:'pause'},state.onset());
  state.onset();
  assert(!state.inline(state.revision,{line:1,revise_at:state.revision}));
  assert(!state.inline(1,candidate));
});
test('revocation stops a second OS command, duplicate and cross-action grants fail closed',()=>{
  const {permits}=require('./write-fence.cjs');
  const ctl=new AbortController();
  const ask=permits(1,()=>ctl.signal.throwIfAborted());
  const paste={seq:1,stage:'paste'},save={seq:1,stage:'save'};
  assert.equal(ask(paste).granted,true);
  ctl.abort();
  assert.equal(ask(save).granted,false);
  assert.throws(()=>ask(save));
  const stale=permits(1,()=>ctl.signal.throwIfAborted());
  assert.equal(stale(paste).granted,false);
  assert.throws(()=>stale(save));
  for(const request of [save,{...paste,seq:2}]){
    const denied=permits(1,()=>{});
    assert.throws(()=>denied(request));
    assert.throws(()=>denied(paste));
  }
});
test('dirty device never claims success or performs compensating writes',async()=>{
  const {desk,notes,edit,progress}=await setup();
  const calls=[];
  desk.issue=async(name,args,check)=>{
    calls.push(name);
    if(name==='type')check();
    return {status:name==='type'?'dirty':'observed',app:'editor',hash:hash('')};
  };
  await assert.rejects(edit(1,'text'));
  assert.deepEqual(calls,['observe','type','observe']);
  assert.deepEqual(progress,[]);
  assert.equal(notes.find(e=>e.event==='withheld').diskUnchanged,true);
  assert(!notes.some(e=>e.event==='verified'));
});
test('checkpoint context keeps confirmed data isolated from the current goal',async()=>{
  const {resumeTask}=require('./rows.cjs');
  assert.equal(resumeTask([],'initial',[]),'initial');
  const {driver,edit}=await setup();
  await edit(1,'untouched');
  await assert.rejects(edit(3,'not submitted'));
  const verified=driver.snapshot();
  verified.push('unsaved');
  assert.deepEqual(driver.snapshot(),['untouched']);
  const prompt=resumeTask(['initial','previous'],'latest',driver.snapshot());
  for(const x of ['initial','previous','latest','untouched'])assert(prompt.includes(x));
  for(const x of ['not submitted','unsaved'])assert(!prompt.includes(x));
});

test('resume reads the document and waits for a new view, rejects changes of focus or contents',async()=>{
  const {driver,edit,desk,notes,writes}=await setup();
  await edit(1,'A');
  const check=()=>{};
  await driver.recheck(check,3);
  const mark=notes.find(e=>e.event==='rechecked');
  assert(mark.count===1&&mark.hash===hash('A')&&mark.phase==='commit');
  assert((await driver.frame()).frame>mark.frame);
  for(const field of [{app:'browser'},{status:'dirty'},{hash:hash('B')}]){
    desk.issue=async()=>({status:'observed',hash:hash('A'),app:'editor',...field});
    await assert.rejects(driver.recheck(check,3),/Unverified/);
  }
  let lost=false;
  desk.issue=async()=>{lost=true;return {status:'observed',app:'editor',hash:hash('A')}};
  await assert.rejects(driver.recheck(()=>{if(lost)throw Error('Lost')},3),/Lost/);
  assert.deepEqual(writes,['A']);
  assert.equal(notes.filter(e=>e.event==='rechecked').length,1);
});
test('resumed Pi action may only extend a matching prefix, including duplicate entries',async()=>{
  const {scoped}=require('./row-scope.cjs');
  const {driver,edit,writes,ctl,desk}=await setup();
  await edit(1,'A');
  const dispatch=driver.bind({signal:ctl.signal,task_id:'test',revision:3});
  const from=goal=>scoped(dispatch,null,goal,driver.snapshot,true,true);
  for(const s of ['unknown','依次是B、A','依次是A'])assert.throws(()=>from(s),/prefix/);
  const run=from('依次是A、A、B。');
  const call=(line,text)=>({name:'type',args:{line,text},id:'edit'+line});
  const finish={name:'finish',args:{},id:'end'};
  for(const c of [call(1,'A'),call(3,'B'),call(2,'X'),finish])assert(!run.accepts(c));
  assert(run.accepts(call(2,'A')));
  await run(call(2,'A'),()=>{});
  assert(!run.accepts(call(2,'A'))&&!run.accepts(finish));
  await run(call(3,'B'),()=>{});
  assert(run.accepts(finish));
  assert.deepEqual(writes,['A','A\nA','A\nA\nB']);
  await desk.issue('type',{text:'user'});
  await assert.rejects(run(finish,()=>{}),/takeover/);
});
