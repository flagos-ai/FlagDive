'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {SpeechGate,Generations,ProgressWatch}=require('../FlagDive/solo/turns.cjs');
const {Receipts}=require('../FlagDive/solo/receipts.cjs');
const {livePlugin,parseEdit,permit,perform}=require('../FlagDive/plugins/keynote/live.cjs');

// One 20 ms, 16 kHz, mono PCM16 packet, generated in memory.
const silence=Buffer.alloc(640),tone=Buffer.alloc(640);
for(let i=0;i<320;i++)tone.writeInt16LE(Math.round(2400*Math.sin(i*Math.PI/20)),2*i);
const edit=action=>parseEdit('edit_keynote',{action});
const page=()=>({layout:'聚焦',title:'A',body:'B'});
function listen(text){
  const gate=new SpeechGate({pause:assert.fail,finish:assert.fail,change:assert.fail});
  gate.hypothesis(text,500);
  return gate.limits;
}

test('a batch requires export consent and is withdrawn on a resumed document',async()=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const start=createRuntime({plugins:[livePlugin([],{compose:true})]});
  const resume=createRuntime({plugins:[livePlugin([page()],{compose:true})]});
  const name='write_and_export_pptx',args={slides:'1|X|Y;2|Q|Z'};
  assert.deepEqual(start.declarations.map(t=>t.name),[name]);
  assert.deepEqual(livePlugin().tools().map(t=>t.name),['edit_keynote']);
  assert.deepEqual(resume.declarations.map(t=>t.name),['edit_keynote']);
  const plan=parseEdit(name,args);
  assert.equal(plan.edits.length,2);
  assert.throws(()=>permit(plan,listen('先别导出'),[]));
  assert.throws(()=>permit(plan,listen('请导出'),[page()]));
  permit(plan,listen('请导出'),[]);
  await assert.rejects(resume.dispatch({name,args}),/disabled/);
});

test('single page mode separates literal text from the action syntax',async()=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[livePlugin([],{single:true})]});
  const name='add_slide',args={...page(),body:'A|B;导出'};
  assert.deepEqual(runtime.declarations.map(t=>t.name),[name]);
  assert.deepEqual(livePlugin([page()],{single:true}).tools().map(t=>t.name),['replace_text']);
  const res=await runtime.dispatch({id:'page-one',name,args,signal:new AbortController().signal,
    execute:async validated=>parseEdit(name,validated)});
  assert.deepEqual(res,{edits:[{kind:'insert',page:args}],exportFile:false});
  assert.deepEqual(parseEdit(name,{...args,layout:'Title and Content'}),res);
  for(const data of [{title:'X',body:'Y'},{...args,body:''},{...args,export:true},{...args,layout:'invalid'}])
    assert.throws(()=>parseEdit(name,data));
});

test('structured corrections require a single field, typed export flag and local permission',()=>{
  const action={field:'title',text:'A;B',export:true};
  const parse=args=>parseEdit('replace_text',args);
  assert.deepEqual(parse(action),{edits:[{kind:'replace',key:'title',value:'A;B'}],exportFile:true});
  assert.throws(()=>permit(parse(action),listen('只改正文，然后导出'),[page()]));
  assert.throws(()=>permit(parse(action),listen('只改标题，不要导出'),[page()]));
  for(const args of [{export:'false'},{field:'both'},{text:''},{other:'extra'}])
    assert.throws(()=>parse({...action,...args}));
});

test('watch only counts idle model units and warns once before giving up',()=>{
  const watch=new ProgressWatch();
  assert.equal(watch.tick(4,true,18),undefined);
  assert.equal(watch.tick(11,true,18),'waiting');
  assert.equal(watch.tick(12,true,18),undefined);
  watch.tick(18,false,18);
  assert.equal(watch.tick(25,true,18),undefined);
  assert.equal(watch.tick(34,true,18),'waiting');
  assert.equal(watch.tick(43,true,18),'timeout');
  watch.reset();
  assert.equal(watch.tick(49,true,Infinity),undefined);
  assert.equal(watch.tick(100,true,Infinity),'waiting');
  assert.equal(watch.tick(101,true,Infinity),undefined);
});

test('armed speech requires two consecutive hot packets and pauses once at the onset',()=>{
  const pauses=[];
  const gate=new SpeechGate({pause:(...args)=>pauses.push(args),finish:assert.fail,change:assert.fail});
  gate.armed=true;
  assert(gate.input(tone,0)>0);
  assert.equal(gate.input(silence,20),0);
  gate.input(tone,40);
  assert.deepEqual(pauses,[]);
  gate.input(tone,60);
  assert.equal(gate.listening,true);
  assert.equal(gate.armed,false);
  gate.input(tone,80);
  for(let i=0;i<17;i++)gate.input(silence,100+i*20);
  assert.equal(gate.listening,true);
  gate.input(silence,440);
  assert.equal(gate.listening,false);
  gate.input(tone,460);
  gate.input(tone,480);
  assert.deepEqual(pauses,[['speech',40]]);
});

test('an explicit stop ends the turn, a negated or quoted stop does not',()=>{
  const stops=[];
  const gate=new SpeechGate({pause:assert.fail,finish:reason=>stops.push(reason),change:assert.fail});
  gate.hypothesis('不要停止操作',300);
  gate.hypothesis('例如“停止操作”',600);
  assert.deepEqual(stops,[]);
  gate.hypothesis('请立即停止操作。',900);
  assert.deepEqual(stops,['voice_stop']);
});

test('preview requires stable audio progress in the same turn',()=>{
  const changes=[];
  const gate=new SpeechGate({pause:assert.fail,finish:assert.fail,change:x=>changes.push(x)});
  gate.hypothesis('显示标题框',100);
  gate.reset();
  gate.hypothesis('显示标题框',500);
  gate.hypothesis('显示标题框',749);
  assert.deepEqual(changes,[]);
  gate.hypothesis('显示标题框',750);
  gate.hypothesis('显示标题框',1200);
  assert.deepEqual(changes,['preview']);
});

test('a title correction cannot replace the body, reinsert a slide or export',()=>{
  for(const text of ['只改标题','只改这页标题，不要导出','请把当前页的标题改为别的内容']){
    const limits=listen(text);
    assert.equal(limits.field,'title',text);
    permit(edit('标题|C'),limits,[page()]);
    for(const action of ['正文|C','2|C|D','标题|C;导出','导出','标题|A'])
      assert.throws(()=>permit(edit(action),limits,[page()]),action);
  }
  assert.throws(()=>permit(edit('标题|C'),listen('请修改标题'),[]));
  assert.throws(()=>edit('标题|C;正文|D'));
  assert.throws(()=>parseEdit('text',{action:'标题|C'}));
});

test('export requires consent and the requested correction must happen first',()=>{
  assert.equal(listen('不要改正文，只改标题').field,'title');
  assert.equal(listen('不要加页，改标题后导出').export,true);
  for(const text of ['不要导出','先别导出','不需要导出','不要保存或导出','导出可以吗？'])
    assert.throws(()=>permit(edit('导出'),listen(text),[page()]),text);
  const limits=listen('请修改标题，然后导出');
  assert.throws(()=>permit(edit('导出'),limits,[page()]));
  permit(edit('标题|C;导出'),limits,[page()]);
});

test('block duplicate inserts within a batch or across turns and honor a page freeze',()=>{
  assert.throws(()=>permit(edit('1|A|D'),{},[page()]));
  assert.throws(()=>permit(edit('1|A|D;2|A|E'),{},[]));
  for(const text of ['不要再加页','不要加新页'])
    assert.throws(()=>permit(edit('1|C|D'),listen(text),[page()]),text);
});

test('a flat insert batch cannot silently export only its first page',()=>{
  assert.deepEqual(edit('1|A|B|2|C|D;导出'),edit('1|A|B;2|C|D;导出'));
  assert.throws(()=>edit(Array(9).fill('1|A|B').join('|')+';导出'));
});

function fixture(pages=[]){
  const turns=new Generations(),id=turns.id,signal=turns.current.signal;
  const check=()=>turns.guard(id);
  const calls=[],events=[];
  const note=(type,data)=>events.push({type,...data});
  const driver={
    app:'Keynote',windowId:3,check:async()=>({window_id:3}),
    mark:()=>({app:'Keynote',id:7,captured:performance.now()}),
    matches:async()=>true,
    insert:async i=>{calls.push('insert');return {ok:true,count:i+1}},
    replace:async(i,key)=>{calls.push('replace:'+key);return {ok:true,count:i+1}},
    save:async()=>calls.push('save'),export:async()=>calls.push('export'),
    verify:async()=>{calls.push('verify');return {ok:true,pages:pages.length}}
  };
  const queue=new Receipts({driver,note,guard:check});
  signal.addEventListener('abort',()=>queue.invalidate('superseded'),{once:true});
  const run=(action,limits)=>perform({edit:edit(action),pages,limits,driver,queue,note,check,
    visible:async()=>calls.push('visible'),progress:()=>calls.push('progress'),preview:{active:false}});
  return {pages,turns,signal,driver,run,calls,events};
}

test('a permitted correction only updates the current title and does not save',async()=>{
  const m=fixture([{...page(),title:'old'},page()]);
  const result=await m.run('标题|C',listen('只改标题'));
  assert.equal(result.exported,false);
  assert.deepEqual(m.pages,[{...page(),title:'old'},{...page(),title:'C'}]);
  assert.deepEqual(m.calls,['replace:title','visible','progress']);
});

test('takeover while checking the original document prevents the pending write',async()=>{
  const m=fixture([page()]);
  m.driver.matches=async()=>{m.turns.next('takeover');return true};
  await assert.rejects(m.run('标题|C;导出',listen('请修改标题，然后导出')),/Superseded/);
  assert.deepEqual(m.calls,[]);
  assert.deepEqual(m.pages,[page()]);
});

test('a withdrawn field cannot be silently widened by another ASR partial',()=>{
  const gate=new SpeechGate({pause:assert.fail,finish:assert.fail,change:assert.fail});
  gate.hypothesis('只改标题',300);
  gate.hypothesis('等一下',600);
  gate.hypothesis('等一下请',900);
  assert.throws(()=>permit(edit('正文|C'),gate.limits,[page()]),/操作范围/);
  gate.hypothesis('等一下请只改正文',1300);
  permit(edit('正文|C'),gate.limits,[page()]);
});

test('authorization is checked again before each insert, save and export',async()=>{
  for(const stage of ['insert','save']){
    const m=fixture(),limits=listen('制作并导出');
    const proceed=m.driver[stage];
    m.driver[stage]=async(...args)=>{
      const reply=await proceed(...args);
      limits.export=false;
      return reply;
    };
    await assert.rejects(m.run('1|A|B;2|C|D;导出',limits),/确认导出/);
    assert.equal(m.pages.length,stage==='insert'?1:2);
    assert(!m.calls.includes('export'));
  }
});

test('an unconfirmed native write leaves the document unsafe to resume',async()=>{
  const m=fixture();
  m.driver.insert=async()=>({ok:false});
  await assert.rejects(m.run('1|A|B;2|C|D',{}),/未核实/);
  assert.equal(m.driver.uncertain,'insert');
  assert.equal(m.pages.length,0);
});

test('a delayed frame requires a fresh window check, and never a second write',async()=>{
  for(const changed of [false,true]){
    let now=0,checks=0,writes=0;
    const driver={windowId:3,app:'Keynote',check:async()=>{
      checks++;
      return {window_id:changed&&checks===2?4:3};
    },mark:()=>{
      if(!now){now=810;return}
      return {app:'Keynote',id:91,captured:now};
    }};
    const queue=new Receipts({driver,clock:()=>now,guard:()=>{},note:()=>{},reacquireMs:1650});
    const result=queue.dispatch('save',1,async mark=>{assert.equal(mark.id,91);writes++});
    if(changed)await assert.rejects(result,/Window changed/);
    else await result;
    assert.equal(checks,2);
    assert.equal(writes,changed?0:1);
  }
});

test('a stop during save blocks export and a late verification cannot mark completion',async()=>{
  for(const stage of ['save','verify']){
    const m=fixture([page()]);
    const gate=new SpeechGate({pause:assert.fail,finish:reason=>m.turns.next(reason),change:assert.fail});
    const proceed=m.driver[stage];
    m.driver[stage]=async(...args)=>{
      const reply=await proceed(...args);
      gate.hypothesis('停止操作',500);
      return reply;
    };
    await assert.rejects(m.run('导出',listen('请导出')),/Superseded/);
    assert.deepEqual(m.calls,stage==='save'?['save']:['save','export','verify']);
    assert(!m.events.some(e=>e.type==='export.verified'));
  }
});

test('a late native reply records the committed page but cannot continue its old turn',async()=>{
  const m=fixture(),submitted=Promise.withResolvers(),reply=Promise.withResolvers();
  m.driver.insert=async()=>{m.calls.push('insert');submitted.resolve();return reply.promise};
  const work=m.run('1|A|B;2|C|D;导出',listen('请制作并导出'));
  await submitted.promise;
  const gate=new SpeechGate({pause:reason=>m.turns.next(reason),finish:assert.fail,change:assert.fail});
  gate.armed=true;
  gate.input(tone,100);
  gate.input(tone,120);
  assert.equal(m.signal.aborted,true);
  assert.equal(m.turns.current.signal.aborted,false);
  reply.resolve({ok:true,count:1});
  await assert.rejects(work,/Superseded/);
  assert.deepEqual(m.pages,[{layout:'封面',title:'A',body:'B'}]);
  assert.deepEqual(m.calls,['insert']);
  assert(!m.events.some(e=>e.state==='verified'||e.type==='export.verified'));
  assert.throws(()=>permit(edit('1|A|B'),{},m.pages));
});
