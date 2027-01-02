'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {leadMs,SerialActions}=require('../FlagDive/plugins/computer/serial.cjs');

test('The denial loop sees only confirmed negative results in different units',()=>{
  const {DenialLoop}=require('../FlagDive/plugins/computer/serial.cjs');
  const loop=new DenialLoop();
  const reject=id=>loop.rejected(id,'click',{target:'private name'},'target_changed');
  for(const id of ['a','b','c'])reject(id);
  assert.equal(loop.stalled,false);
  for(const id of ['a','b','c'])loop.consumed(id,2);
  loop.consumed('c',3);
  assert.equal(loop.stalled,false);
  reject('d');loop.consumed('d',3);
  reject('e');
  assert.equal(loop.stalled,false);
  assert.equal(loop.consumed('e',4),true);
  assert.equal(loop.consumed('unrelated',5),undefined);
  assert.equal(loop.stalled,true);
  assert.equal(JSON.stringify(loop),'{}');
  loop.reset();
  assert.equal(loop.stalled,false);
});

test('The Freefall cycle check survives argument order but respects progress and scope',()=>{
  const {DenialLoop}=require('../FlagDive/plugins/computer/serial.cjs');
  for(const mode of ['alternate','progress','cancel','idle','different','unknown','backlog']){
    const loop=new DenialLoop();
    for(let i=0;i<4;i++){
      const dest=mode==='different'?i:i%2;
      const args=i<2?{start:'q',end:dest}:{end:dest,start:'q'};
      const reason=mode==='unknown'?'posting_unknown':mode==='backlog'?'Queue full':'scene_changed';
      loop.rejected(String(i),'drag',args,reason);
      if(mode==='cancel'&&i===1)loop.reset();
      loop.consumed(String(i),i+(i>=2&&mode==='idle'?5:0));
      if(mode==='progress'&&i===2)loop.reset();
    }
    assert.equal(loop.stalled,mode==='alternate',mode);
  }
});

test('live proposals bind only acknowledged slots inside the producing unit',()=>{
  const {DecisionFrames}=require('../FlagDive/plugins/computer/live-input.cjs');
  const views=new DecisionFrames();
  const media={units:0,stack:10,accepted:16},latest={serial:115,epoch:0};
  const at=accepted=>views.bind({...media,accepted},latest);
  for(let i=0;i<16;i++)views.observe({serial:100+i,epoch:0},i);
  assert.deepEqual(at(16),{unit:0,slot:9,serial:109});
  assert.deepEqual(at(9),{unit:0,slot:8,serial:108});
  assert.equal(at(0),undefined);
  assert.equal(views.bind(media,{...latest,epoch:1}),undefined);
  assert.equal(views.bind(media,{...latest,serial:108}),undefined);
  media.units=1;
  assert.equal(at(10),undefined);
  assert.deepEqual(at(16),{unit:1,slot:15,serial:115});
  views.reset();
  assert.equal(at(16),undefined);
  views.observe(latest,17);
  assert.equal(at(17),undefined);
  assert.deepEqual(at(18),{unit:1,slot:17,serial:115});
  for(let i=18;i<60;i++)views.observe(latest,i);
  assert.equal(at(18),undefined);
});

test('live dispatch keeps the original source serial despite a newer identical frame',async()=>{
  const gate=Promise.withResolvers(),seen=[];
  let frame={id:25,serial:21,stamp:'identical',epoch:2};
  const serial=new SerialActions({live:true,signal:new AbortController().signal,
    note(){},snapshot:()=>frame,refuse:()=>assert.fail('valid dependent action'),
    execute:async(id,name,args,generation,batch,origin,decision)=>{
      seen.push([id,origin.serial,decision.serial]);await gate.promise;
    }});
  const active=serial.enqueue('one','move',{},undefined,{serial:13});
  frame={...frame,id:26,serial:22};
  serial.enqueue('two','key',{},undefined,{serial:14});
  frame={...frame,id:28,serial:24};
  gate.resolve();
  await active;
  assert.deepEqual(seen,[['one',21,13],['two',22,14]]);
});

test('A live up event follows the owned down even if a drag preview changes pixels',async()=>{
  for(const mode of ['moving','still','expired','epoch','cancel','suspended','lost']){
    const gate=Promise.withResolvers(),sent=[],refused=[];
    let frame={id:41,stamp:'a',epoch:2};
    const serial=new SerialActions({live:true,signal:new AbortController().signal,
      note(){},snapshot:()=>frame,refuse:id=>refused.push(id),
      execute:async id=>{sent.push(id);await gate.promise}});
    const active=serial.enqueue('down','hold',{control:'42,612'});
    serial.enqueue('up','release',{});
    if(mode==='moving')frame={...frame,id:43,stamp:'drag-preview'};
    if(mode==='expired')serial.queue[0].at-=501;
    if(mode==='epoch')frame={...frame,epoch:3};
    if(mode==='cancel')serial.invalidate();
    if(mode==='suspended')serial.suspend();
    if(mode==='lost')frame=null;
    gate.resolve();
    await active;
    const valid=['moving','still'].includes(mode);
    assert.deepEqual(sent,valid?['down','up']:['down']);
    assert.deepEqual(refused,valid?[]:['up']);
  }
});

test('Image-based repeat detection cannot suppress release or reset the down limit',()=>{
  const {InputGuard}=require('../FlagDive/plugins/computer/live-input.cjs');
  const guard=new InputGuard(),image={stamp:'still',epoch:1};
  const down={action:'hold',key:'d'},up={action:'release'};
  for(const cmd of [down,up,down,up,up,up,up,up,up,up]){
    guard.check(cmd,image);
    guard.record(cmd,image,image);
  }
  assert.throws(()=>guard.check(down,image),/repeated_without_change/);
});
const {verify}=require('../scripts/x11/verify.cjs');

test('recorded endings near the unit boundary move half a unit without trimming',()=>{
  for(const ms of [2000,2120,2980])assert.equal(leadMs(ms*32),500);
  for(const ms of [2150,2500,2750])assert.equal(leadMs(ms*32),0);
});

function fixture(){
  const gate=Promise.withResolvers(),controller=new AbortController();
  const a={stamp:'a',epoch:1},b={stamp:'b',epoch:1};
  const executed=[],refused=[],media={frame:b};
  const s=new SerialActions({signal:controller.signal,note(){},snapshot:()=>media.frame,
    refuse:id=>refused.push(id),async execute(id,name,args){
      executed.push(id);
      if(id==='1')await gate.promise;
      const command={action:name,...args};
      s.check(command,b);
      s.record(command,id==='1'?a:b,b,true);
    }});
  const run=s.enqueue('1','click',{});
  return {s,media,gate,controller,executed,refused,run};
}
test('an observed focus change can precede an ordered edit, save and verification request',async()=>{
  const {s,gate,executed,refused,run}=fixture();
  s.enqueue('2','type',{text:'ok'});
  s.enqueue('3','key',{key:'ctrl+s'});
  s.enqueue('4','finish',{});
  s.enqueue('overflow','type',{});
  assert.deepEqual(executed,['1']);
  gate.resolve();await run;
  assert.deepEqual(executed,['1','2','3','4']);
  assert.deepEqual(refused,['overflow']);
  assert.throws(()=>s.check({key:'ctrl+s'},{stamp:'b',epoch:1}),/edit/);
});
test('cancel, retired proposals, stale windows and old coordinates cannot post',async()=>{
  for(const reason of ['abort','retired','focus','epoch','click','switch_app','expired']){
    const {s,media,gate,controller,executed,run}=fixture();
    s.enqueue('2',['click','switch_app'].includes(reason)?reason:'type',{});
    if(reason==='abort')controller.abort();
    if(reason==='retired')s.invalidate();
    if(reason==='focus')media.frame={stamp:'a',epoch:1};
    if(reason==='epoch')media.frame={stamp:'b',epoch:2};
    if(reason==='expired')s.queue[0].at-=3000;
    gate.resolve();await run;
    assert.deepEqual(executed,['1'],reason);
    assert.equal(s.queue.length,0);
  }
});
test('no effect means no local finish and no save without a prior edit',()=>{
  const s=new SerialActions({});
  const f={stamp:'a',epoch:0};
  s.record({action:'click'},f,f,false);
  assert.throws(()=>s.check({action:'finish'},f),/Unverified/);
  assert.throws(()=>s.check({action:'key',key:'ctrl+s'},f),/edit/);
});
test('the independent judge requires an exact effect after matched posts and observations',()=>{
  const grade={exact:true,saved:true},request={type:'verification.requested'};
  const done={type:'computer.done',stats:{errors:0,frames:100,accepted:100}};
  const action=(id,name,args)=>[
    {type:'tool_call',id,name,args},{type:'input.sent',id,name},{type:'input.observed',id,name}
  ];
  const writes=[...action('a','type',{}),...action('b','key',{key:'ctrl+s'})];
  const all=[...writes,request,done];
  assert.deepEqual(verify(all,grade),{requested:true,exact:true,verified:true,done:true});
  assert.equal(verify(all,{...grade,exact:false}).done,false);
  assert.equal(verify([...writes,done],grade).done,false);
  assert.equal(verify([request,done],grade).done,false);
  assert.equal(verify(all.filter(e=>e.id!=='a'),grade).done,false);
  assert.equal(verify([...all,{type:'input.sent',id:'x',name:'type'}],grade).done,false);
  assert.equal(verify([...action('a','click',{}),request,done],{exact:true,selected:[0],target:1}).done,false);
});

test('only a fresh consumed receipt can trigger one decision reminder',()=>{
  const {ReceiptWatch}=require('../FlagDive/plugins/computer/serial.cjs');
  const f={stamp:'window',epoch:0};
  const watch=new ReceiptWatch();
  watch.proposed('1');watch.sent('1',f,1);
  assert.equal(watch.due(f,1,10),undefined);
  watch.proposed('2');watch.sent('2',f,1);
  watch.applied('1',11);
  assert.equal(watch.due(f,1,14),undefined);
  watch.applied('2',15);
  assert.equal(watch.due(f,1,17),undefined);
  assert.equal(watch.due(f,1,18),'2');
  watch.proposed('3');watch.sent('3',f,1);watch.applied('3',19);
  assert.equal(watch.due(f,1,22),undefined);
  for(const args of [[null,1,4],[{...f,epoch:1},1,4],[{...f,stamp:'other'},1,4],[f,2,4],[f,1,10]]){
    const w=new ReceiptWatch();
    w.proposed('a');w.sent('a',f,1);w.applied('a',1);
    assert.equal(w.due(...args),undefined);
    assert.equal(w.due(f,1,5),undefined);
  }
});

test('a cancelled response retires old inputs but the completed instruction can ask once',()=>{
  const {ReceiptWatch}=require('../FlagDive/plugins/computer/serial.cjs');
  const w=new ReceiptWatch(),f={stamp:'A',epoch:0};
  w.proposed('old');w.sent('old',f,1);w.applied('old',7);
  assert.equal(w.due(f,2,11),undefined);
  w.speechEnd(7400,3,2);
  const check=extra=>w.speechDue({sentMs:7800,processedMs:7600,revision:3,
    fresh:true,pending:false,...extra});
  assert.equal(check({processedMs:7200}),false);
  assert.equal(check({fresh:false}),false);
  assert.equal(check({pending:true}),false);
  assert.equal(check(),true);
  assert.equal(check(),false);
  assert.equal(w.due(f,2,11),undefined);
  w.proposed('fresh');w.sent('fresh',f,2);w.applied('fresh',9);
  assert.equal(w.due(f,2,12),'fresh');
});

test('a new proposal, a changed view or expiration suppresses speech recovery',()=>{
  const {ReceiptWatch}=require('../FlagDive/plugins/computer/serial.cjs');
  for(const event of ['proposal','view','expired','quiet']){
    const w=new ReceiptWatch();
    w.speechEnd(8000,3,0);
    const now={sentMs:8700,processedMs:8600,revision:3,fresh:true,pending:false};
    if(event==='proposal')w.proposed('next');
    assert.equal(w.speechDue({...now,revision:event==='view'?4:3,
      sentMs:event==='expired'?13000:8700}),false);
    assert.equal(w.speechDue({...now,sentMs:10500}),event==='quiet');
  }
});

test('a verified focus change has a separate bounded budget after a refusal reminder',()=>{
  const {ReceiptWatch}=require('../FlagDive/plugins/computer/serial.cjs');
  const f={stamp:'source',epoch:1},editor={stamp:'editor',epoch:1};
  const w=new ReceiptWatch();
  w.proposed('denied');w.sent('denied',f,2,4);w.applied('denied',14);
  assert.equal(w.due(f,2,17,4),'denied');
  w.proposed('focus');w.focused('focus');w.sent('focus',editor,2,5);
  assert.equal(w.due(editor,2,20,5),undefined);
  w.applied('focus',20);
  assert.equal(w.due(editor,2,21,5),undefined);
  assert.equal(w.due(editor,2,22,5),'focus');
  assert.equal(w.due(editor,2,23,5),undefined);
  w.proposed('again');w.focused('again');w.sent('again',f,2,6);w.applied('again',24);
  assert.equal(w.due(f,2,27,6),undefined);
});

test('a newer proposal, cancellation or an intervening focus round trip retires the reminder',()=>{
  const {ReceiptWatch}=require('../FlagDive/plugins/computer/serial.cjs');
  const f={stamp:'source',epoch:1};
  for(const change of ['proposal','cancel','return','stale','mask']){
    const w=new ReceiptWatch();
    w.proposed('click');w.focused('click');w.sent('click',f,3,2);
    if(change==='proposal')w.proposed('edit');
    w.applied('click',20);
    assert.equal(w.due(change==='mask'?null:f,change==='cancel'?4:3,
      change==='stale'?28:22,change==='return'?4:2),undefined,change);
    assert.equal(w.due(f,3,23,2),undefined);
  }
});

test('an effect can request earlier review only after consumption, within the existing budget',()=>{
  const {ReceiptWatch}=require('../FlagDive/plugins/computer/serial.cjs');
  const w=new ReceiptWatch(),f={stamp:'one',epoch:1};
  w.proposed('a');w.sent('a',f,1,4,true);
  assert.equal(w.due(f,1,10,4),undefined);
  w.applied('a',10);
  assert.equal(w.due(f,1,10,4),undefined);
  assert.equal(w.due(f,1,11,4),'a');
  w.proposed('b');w.sent('b',f,1,4);w.applied('b',12);
  assert.equal(w.due(f,1,15,4),undefined);
});

test('consumed denial has one retry, no replay, and leaves one ordinary idle prompt',()=>{
  const {ReceiptWatch}=require('../FlagDive/plugins/computer/serial.cjs');
  const w=new ReceiptWatch(),frame={stamp:'editor',epoch:1};
  w.proposed('blocked');w.sent('blocked',frame,1,3,false,true);
  assert.equal(w.due(frame,1,12,3),undefined);
  w.applied('blocked',12);
  assert.equal(w.due(frame,1,13,3),'blocked');
  assert.ok(w.retryUsed);
  assert.equal(w.due(frame,1,15,3),undefined);
  assert.equal(w.due(frame,1,16,3),'blocked');
  w.proposed('other');w.sent('other',frame,1,3,false,true);w.applied('other',16);
  assert.equal(w.due(frame,1,20,3),undefined);
});

test('early refusal recovery waits for a stable post-speech view, expires on any newer decision',()=>{
  const {ReceiptWatch}=require('../FlagDive/plugins/computer/serial.cjs');
  const f={stamp:'test',epoch:4};
  for(const event of ['cancel','proposal','switch','stable']){
    const w=new ReceiptWatch();
    w.proposed('blocked');
    w.afterSpeech(f,3,2,6);
    if(event==='proposal')w.proposed('later');
    assert.equal(w.due(f,3,8,2),undefined);
    assert.equal(w.due(f,event==='cancel'?4:3,9,event==='switch'?3:2),event==='stable'?'blocked':undefined);
    assert.equal(w.due(f,3,10,2),undefined);
  }
});

test('video suspension retires the queue but permits a confirmed in-flight readback',async()=>{
  const {s,gate,executed,refused,run}=fixture();
  s.enqueue('edit','type',{text:'skip'});
  s.enqueue('save','key',{key:'ctrl+s'});
  s.suspend();
  assert.deepEqual(refused,['edit','save']);
  assert.throws(()=>s.check({action:'finish'},{stamp:'b',epoch:1}),/Unverified/);
  gate.resolve();await run;
  assert.deepEqual(executed,['1']);
  s.check({action:'finish'},{stamp:'b',epoch:1});
  assert.throws(()=>s.check({action:'finish'},{stamp:'b',epoch:2}),/Unverified/);
  assert.throws(()=>s.check({key:'ctrl+s'},{stamp:'b',epoch:1}),/edit/);
});
