'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createPlan}=require('../FlagDive/plugins/keynote/resume.cjs');
const {Receipts}=require('../FlagDive/solo/receipts.cjs');

const pagesFor=length=>Array.from({length},(_,i)=>`${i%6+1}|Title ${i+1}|Body ${i+1}`).join(';');
const first={action:pagesFor(6)+';导出'};
const correction=(text,exportFile=true)=>({text,resume:true,export:exportFile});

// Only the native boundary is faked. The same plugin, Pi dispatch, receipts
// and edit/readback gates as the live session process each generation.
async function fixture(count=6){
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const plan=createPlan({count}),pages=[],disk=[],events=[];
  const driver={
    app:'Keynote',windowId:15,
    check:async()=>({window_id:15}),
    mark:()=>({app:'Keynote',captured:performance.now()}),
    async matches(expected){return JSON.stringify(disk)===JSON.stringify(expected)},
    async insert(index,page){
      assert.equal(index,disk.length);
      disk.push({...page});
      return {ok:true,count:disk.length};
    },
    async replace(index,field,old,page){
      assert.equal(index,disk.length-1);
      assert.equal(field,'title');
      assert.deepEqual(disk[index],old);
      assert.equal(old.body,page.body);
      disk[index]={...page};
      return {ok:true,count:disk.length};
    },
    async save(expected){assert.deepEqual(disk,expected)},
    async export(total){assert.equal(total,disk.length)},
    async verify(expected){return {ok:await this.matches(expected),pages:disk.length}}
  };
  function turn(generation,{hint='',literal,limits={},at}={}){
    const plugin=plan.plugin(pages,{generation,hint,literal});
    const controller=new AbortController();
    const check=()=>controller.signal.throwIfAborted();
    function note(type,data){
      events.push({generation,type,...data});
      if(type==='edit.readback'&&data.kind==='insert'&&data.count===at)controller.abort(Error('interrupted'));
    }
    const queue=new Receipts({guard:check,driver,note});
    queue.generation=generation;
    const runtime=createRuntime({plugins:[plugin],note});
    let seq=0;
    const name=generation?'replace_text':'edit_keynote';
    assert.deepEqual(runtime.declarations.map(t=>t.name),[name]);
    const dispatch=(args,tool=name)=>runtime.dispatch({id:`call-${generation}-${++seq}`,name:tool,args,signal:controller.signal,
      execute:async(validated,progress)=>{
        const edit=plugin.parseEdit(tool,validated);
        plugin.validateHint(edit);
        return plugin.perform({driver,queue,check,note,pages,edit,limits,progress,preview:{active:false},visible:async()=>check()});
      }});
    return {dispatch,plugin};
  }
  return {turn,pages,disk,plan,events,driver};
}

test('two interruptions resume the uncommitted suffix once, with fresh permissions',async()=>{
  const {turn,pages,disk,plan,events}=await fixture();
  await assert.rejects(turn(0,{at:1,limits:{export:true}}).dispatch(first),/interrupted/);
  assert.equal(disk.length,1);
  assert.equal(plan.snapshot().length,6);
  plan.snapshot()[2].body='ignored';
  const second=turn(1,{at:3,hint:'标题改成“New A”，继续制作',limits:{field:'title',keepBody:true,resume:true}});
  await assert.rejects(second.dispatch(first,'edit_keynote'),/disabled/);
  await assert.rejects(second.dispatch(correction('New B',false)),/重新调用/);
  await assert.rejects(second.dispatch(correction('New A',false)),/interrupted/);
  assert.equal(disk.length,3);
  assert.equal(disk[0].title,'New A');
  const third=turn(2,{literal:'New C',limits:{field:'title',keepBody:true,resume:true,export:true}});
  const result=await third.dispatch(correction('New C'));
  assert.deepEqual(result,{ok:true,pages:6,exported:true});
  assert.deepEqual(pages,disk);
  const expected=plan.snapshot();
  assert.equal(expected[0].title,'Title 1');
  assert.equal(expected[2].body,'Body 3');
  expected[0].title='New A';
  expected[2].title='New C';
  assert.deepEqual(disk,expected);
  const by=type=>events.filter(e=>e.type===type);
  assert.equal(by('plan.accepted').length,1);
  assert.deepEqual(by('plan.resume').map(e=>[e.generation,e.from,e.remaining,e.exportFile]),[[1,1,5,false],[2,3,3,true]]);
  assert.deepEqual(by('edit.request').map(e=>[e.generation,e.kind,e.index]),[
    [0,'insert',0],[1,'replace',0],[1,'insert',1],[1,'insert',2],[2,'replace',2],
    [2,'insert',3],[2,'insert',4],[2,'insert',5]]);
  assert.deepEqual(by('export.verified').map(e=>e.generation),[2]);
  await assert.rejects(third.dispatch(correction('New C')),/已失效/);
});

test('first turn requires a complete plan and a model request as well as export consent',async()=>{
  const {turn,pages,events,plan}=await fixture(3);
  const initial=turn(0,{limits:{export:true}});
  for(const action of [pagesFor(2),pagesFor(4),'标题|New','1|A|B;2|A|C;3|D|E'])
    await assert.rejects(initial.dispatch({action}));
  assert.deepEqual(plan.snapshot(),[]);
  assert.equal(pages.length,0);
  assert.equal((await initial.dispatch({action:pagesFor(3)})).exported,false);
  assert(!events.some(e=>e.type==='save.request'));
  const another=await fixture();
  await assert.rejects(another.turn(0).dispatch(first),/确认导出/);
  assert.equal(another.pages.length,0);
  const third=await fixture();
  assert.equal((await third.turn(0,{limits:{export:true}}).dispatch(first)).exported,true);
});

test('correction permissions and model flags are independent of the interrupted request',async()=>{
  for(const limits of [{},{resume:true,keepTitle:true},{resume:true,noAdd:true},{resume:true,withdrawn:true},
    {resume:true,field:'body'},{resume:true,export:false}]){
    const {turn,disk,events}=await fixture();
    await assert.rejects(turn(0,{at:1,limits:{export:true}}).dispatch(first));
    const next=turn(1,{literal:'Fresh',limits});
    await assert.rejects(next.dispatch(correction('Fresh',limits.export===false)));
    assert.deepEqual(disk.map(p=>p.title),['Title 1']);
    assert(!events.some(e=>e.type==='plan.resume'||e.type==='save.request'));
  }
  const {turn,disk}=await fixture();
  await assert.rejects(turn(0,{at:1,limits:{export:true}}).dispatch(first));
  const next=turn(1,{literal:'Fresh',limits:{resume:true,export:true}});
  for(const args of [correction('Wrong'),{text:'Fresh',export:false},{text:'Fresh',export:false,resume:'true'},
    {...correction('Fresh'),field:'body'}, {text:'Fresh',resume:false,export:true}])
    await assert.rejects(next.dispatch(args));
  assert.equal((await next.dispatch({text:'Fresh',resume:false,export:false})).exported,false);
  assert.deepEqual(disk.map(p=>p.title),['Fresh']);
});

test('never resumes after user edits, unknown native replies or a stale generation',async()=>{
  const {turn,disk,driver,pages,plan}=await fixture();
  await assert.rejects(turn(0,{at:1,limits:{export:true}}).dispatch(first));
  const old=turn(1,{limits:{resume:true}});
  const next=turn(2,{limits:{resume:true}});
  await assert.rejects(old.dispatch(correction('Old',false)),/已失效/);
  driver.uncertain='insert';
  await assert.rejects(next.dispatch(correction('New',false)),/不匹配/);
  driver.uncertain=null;
  disk[0].body='User edit';
  await assert.rejects(next.dispatch(correction('New',false)),/用户修改/);
  assert.deepEqual(disk.map(p=>p.title),['Title 1']);
  assert.throws(()=>plan.plugin([...pages],{generation:3}));
  pages[0].body='Unverified';
  assert.throws(()=>turn(3));
});
