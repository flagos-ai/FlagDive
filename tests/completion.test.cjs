'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Realtime}=require('../FlagDive/solo/realtime.cjs');
const {tools,EffectReview,FrameBoundary}=require('../FlagDive/plugins/computer/live-input.cjs');

test('media recovery requires a new, accepted frame in the proposing unit or earlier',()=>{
  assert.throws(()=>new FrameBoundary(-2));
  const boundary=new FrameBoundary(7);
  boundary.observe({serial:7,stamp:'delayed'},18);
  boundary.observe({serial:8},19);
  assert.equal(boundary.covered(2,10,30),false);
  boundary.observe({serial:9,stamp:'same scene'},20);
  assert.equal(boundary.covered(1,10,24),false);
  assert.equal(boundary.covered(2,10,20),false);
  assert.equal(boundary.covered(2,10,21),true);
  boundary.observe({serial:10,stamp:'new scene'},35);
  assert.equal(boundary.covered(2,10,21),true);
  const second=new FrameBoundary(10);
  second.observe({serial:10,stamp:'new scene'},36);
  assert.equal(second.covered(4,10,40),false);
});

test('late delivery, held slots and a different epoch cannot manufacture post-action evidence',()=>{
  const before={stamp:'a',serial:4,epoch:8};
  const r=new EffectReview(before,7);
  assert.throws(()=>new EffectReview(before,3));
  for(let i=4;i<=7;i++)r.observe({...before,serial:i,stamp:'b'},i+1);
  r.observe({...before,serial:9,epoch:9,stamp:'c'},9);
  assert.equal(r.first,undefined);
  assert.equal(r.covered(5,10,60),false);
  r.observe({...before,serial:8},10);
  r.observe({...before,serial:8},11);
  r.observe({...before,serial:7},12);
  assert.equal(r.changed,undefined);
  assert.equal(r.first,10);
  assert.equal(r.covered(0,10,20),false);
  assert.equal(r.covered(1,10,10),false);
  assert.equal(r.covered(1,10,11),true);
  assert.equal(r.effectCovered(1,10,11),false);
  r.observe({...before,serial:9},13);
  assert.equal(r.changed,false);
  assert.equal(r.effectCovered(1,10,13),false);
  assert.equal(r.effectCovered(1,10,14),true);
});

test('the first unchanged post-input frame cannot stand in for a later effect',()=>{
  const r=new EffectReview({stamp:'initial',epoch:2,serial:6},6);
  r.observe({stamp:'initial',epoch:2,serial:7,id:41},9);
  r.observe({stamp:'changed',epoch:2,serial:8,id:42},10);
  r.observe({stamp:'later',epoch:2,serial:9,id:43},11);
  assert.equal(r.first,9);
  assert.equal(r.effectSlot,10);
  assert.equal(r.effectFrame,42);
  assert.equal(r.effectCovered(0,10,11),false);
  assert.equal(r.effectCovered(1,10,10),false);
  assert.equal(r.effectCovered(1,10,11),true);
});

test('a changed post-action capture can be reported immediately without inferring success',()=>{
  const r=new EffectReview({stamp:'a',epoch:8,serial:40},42);
  r.observe({stamp:'changed',epoch:8,serial:43},37);
  assert.equal(r.changed,true);
  assert.equal(r.covered(2,10,39),false);
  assert.equal(r.covered(3,10,39),true);
});

function session(t,scope='live-input',omni=true,finishVisible){
  const sent=[],actions=[],events=[];
  const voice=new Realtime({scope,taskPrompt:'Review the result.',transport(){},
    hz:scope==='verified'?1:10,omni,quiet:omni,tools:tools().filter(t=>['key','finish'].includes(t.name)),
    finishVisible,onCall:(id,name)=>actions.push([id,name]),emit:(type,data)=>events.push({type,...data}),onClose(){}});
  t.after(()=>voice.close());
  voice.state='ready';
  voice.receipts=omni;
  voice.ws={readyState:1,bufferedAmount:0,terminate(){},send:raw=>sent.push(JSON.parse(raw))};
  const call=(id,name,args='{}')=>voice.event({type:'response.function_call_arguments.done',
    call_id:id,name,arguments:args});
  const unit=()=>voice.event({type:'sglang.unit.done',unit_id:'unit_'+voice.units,
    sglang:{media_time:{t_start_ms:voice.units*1000,duration_ms:1000}}});
  const ack=(id,done)=>voice.event({type:'conversation.item.'+(done?'done':'added'),
    item:{type:'function_call_output',call_id:id,status:'completed'},sglang:{unit_id:'unit_'+voice.units}});
  return {voice,call,unit,ack,actions,events,sent};
}

test('a late image receipt cannot approve an earlier finish within the same unit',t=>{
  const r=new EffectReview({stamp:'initial',epoch:1,serial:6},6);
  r.observe({stamp:'new',epoch:1,serial:7,id:42},9);
  const {voice,call,unit,actions,events,ack}=session(t,'live-input',true,
    ()=>r.effectCovered(voice.units,voice.stack,voice.accepted));
  voice.frames=10;
  for(let i=0;i<9;i++)voice.event({type:'sglang.input_image.accepted'});
  call('early','finish');
  voice.event({type:'sglang.input_image.accepted'});
  unit();
  assert.deepEqual(actions,[]);
  assert.ok(events.some(e=>e.type==='input.rejected'&&e.reason==='await_fresh_view'));
  ack('early',false);
  ack('early',true);
  call('new','finish');
  unit();
  assert.deepEqual(actions,[['new','finish']]);
});

for(const scope of ['verified','live-input']){
  test(scope+' holds only finish, rejects a mixed unit and allows a fresh decision',t=>{
    const {voice,call,unit,actions,events,sent,ack}=session(t,scope);
    const begin=()=>{
      if(scope==='verified'){
        voice.maxBytes=524288;
        voice.screenshot('/9j/AA==');
      }
    };
    const replies=()=>sent.filter(e=>e.item?.type==='function_call_output').map(e=>e.item.call_id);
    begin();
    call('a','finish');
    call('b','key','{"key":"g"}');
    assert.deepEqual(actions,[]);
    assert.deepEqual(replies(),[]);
    unit();
    assert.deepEqual(actions,[]);
    assert.deepEqual(replies(),['a','b']);
    assert.equal(events.filter(e=>e.type==='input.rejected'&&e.reason==='conflicting_actions').length,2);
    begin();
    for(const id of ['a','b']){ack(id,false);ack(id,true)}
    call('c','key','{"key":"w"}');
    assert.deepEqual(actions,[['c','key']]);
    voice.respond('c',{posted:true});
    call('d','finish');
    unit();
    assert.equal(actions.length,1);
    begin();
    for(const id of ['c','d']){ack(id,false);ack(id,true)}
    call('e','finish');
    assert.equal(actions.length,1);
    unit();
    assert.deepEqual(actions.at(-1),['e','finish']);
  });
}

for(const omni of [false,true]){
  test('live results stay in proposal order without pausing media, omni='+omni,t=>{
    const {voice,actions,call,unit,sent,ack}=session(t,'live-input',omni);
    voice.frames=17;
    call('first','key','{"key":"g"}');
    call('next','key','{"key":"x"}');
    call('invalid','key','[');
    assert.deepEqual(actions,[['first','key'],['next','key']]);
    assert.equal(voice.respond('next',{posted:false,status:'repeated_without_change'}),true);
    assert.equal(voice.respond('next',{posted:true}),false);
    assert.deepEqual(sent,[]);
    assert.throws(()=>ack('next',true),/unexpected result receipt/);
    unit();
    assert.deepEqual(sent,[]);
    voice.event({type:'sglang.input_image.accepted'});
    assert.equal(voice.accepted,1);
    voice.respond('first',{posted:true,status:'screen_unchanged',action:'key'});
    assert.deepEqual(sent.map(e=>e.item.call_id),['first','next','invalid']);
    const results=sent.map(e=>JSON.parse(e.item.output));
    assert.equal(results[0].posted,true);
    assert.equal(results[1].status,'repeated_without_change');
    assert.notEqual(results[2].posted,true);
    for(const id of ['first','next','invalid']){ack(id,false);ack(id,true)}
    call('later','key');
    voice.respond('later',{posted:true});
    assert.equal(sent.at(-1).item.call_id,'later');
  });
}

test('live results have bounded backlog and never skip an unresolved head',t=>{
  const {call,voice,actions,sent}=session(t);
  call('first','key');
  for(let i=1;i<32;i++){
    call('denial-'+i,'key');
    voice.respond('denial-'+i,{posted:false,status:'expired_input'});
  }
  assert.throws(()=>call('overflow','key'),/too many pending tool results/);
  assert.equal(voice.calls.has('overflow'),false);
  assert.equal(actions.length,32);
  assert.deepEqual(sent,[]);
  voice.respond('first',{posted:true,action:'key'});
  assert.equal(sent.length,32);
  assert.equal(sent[0].item.call_id,'first');
});

for(const omni of [false,true]){
  test('direct end keeps an outstanding input uncertain and a deferred finish unposted, omni='+omni,t=>{
    const {voice,call,sent,actions}=session(t,'live-input',omni);
    call('unresolved','key','{"key":"g"}');
    call('held','finish');
    assert.deepEqual(actions,[['unresolved','key']]);
    voice.end();
    assert.deepEqual(sent.map(e=>e.item?.call_id??e.type),['unresolved','held','sglang.input_audio.end']);
    assert.deepEqual(JSON.parse(sent[0].item.output),{status:'posting_unknown'});
    const claim=JSON.parse(sent[1].item.output);
    assert.equal(claim.posted,false);
    assert.equal(claim.status,'cancelled');
    assert.equal(voice.respond('unresolved',{posted:true}),false);
  });
}

test('a live cutoff retires a blocked head before forwarding an already resolved rejection',t=>{
  const {voice,call,sent}=session(t);
  call('writing','key');
  call('declined','key');
  voice.respond('declined',{posted:false,status:'expired_input'});
  voice.sealInputs();
  const {retirePending}=require('../FlagDive/plugins/computer/live-input.cjs');
  retirePending(voice,new Set(),'writing');
  voice.end();
  assert.deepEqual(sent.map(e=>e.item?.call_id??e.type),['writing','declined','sglang.input_audio.end']);
  assert.deepEqual(JSON.parse(sent[0].item.output),{status:'posting_unknown'});
  assert.deepEqual(JSON.parse(sent[1].item.output),{posted:false,status:'expired_input'});
});

test('a late receipt cannot inform an earlier completion claim',t=>{
  const {voice,call,unit,ack,actions,events}=session(t);
  call('a','key');
  voice.respond('a',{posted:true});
  unit();
  ack('a',false);
  call('b','finish');
  ack('a',true);
  unit();
  assert.deepEqual(actions,[['a','key']]);
  assert.ok(events.some(e=>e.id==='b'&&e.reason==='receipt_pending'));
});

test('legacy Omni keeps submission unconfirmed and still checks the batch',t=>{
  const {voice,call,unit,actions}=session(t);
  voice.receipts=false;
  call('a','key');
  voice.respond('a',{posted:true});
  unit();
  call('b','finish');
  unit();
  assert.equal(voice.calls.get('a'),'unconfirmed');
  assert.deepEqual(actions,[['a','key'],['b','finish']]);
});

test('standard upstream waits for item.done without an extension-specific receipt',t=>{
  const {voice,call,unit,actions}=session(t,'live-input',false);
  call('a','key');
  voice.respond('a',{posted:true});
  unit();
  assert.equal(voice.calls.get('a'),'sent');
  voice.event({type:'conversation.item.done',item:{type:'function_call_output',call_id:'a',status:'completed'}});
  call('b','finish');
  unit();
  assert.deepEqual(actions,[['a','key'],['b','finish']]);
});

for(const scope of ['verified','live-input']){
  test(scope+' repeated terminal claims keep every negative receipt and send one bounded correction',t=>{
    const {voice,call,unit,actions,events,sent,ack}=session(t,scope);
    voice.canRemind=true;
    const start=()=>{
      if(scope==='verified'){voice.maxBytes=524288;voice.screenshot('/9j/AA==')}
    };
    const outputs=()=>sent.filter(e=>e.item?.type==='function_call_output')
      .map(e=>({id:e.item.call_id,...JSON.parse(e.item.output)}));
    const ids=[];
    for(const count of [2,5,3]){
      start();
      for(let i=0;i<count;i++){
        const id='id-'+ids.length;
        ids.push(id);call(id,'finish');
      }
      unit();
      for(const id of ids.slice(-count)){ack(id,false);ack(id,true)}
      assert.equal(actions.length,0);
    }
    assert.equal(outputs().length,ids.length);
    assert.deepEqual(new Set(outputs().map(r=>r.id)),new Set(ids));
    assert.ok(outputs().every(r=>r.status==='conflicting_actions'&&r.posted===false));
    assert.deepEqual(outputs().filter(r=>r.review).map(r=>r.review),['recheck_goal_one_call_only']);
    assert.deepEqual(events.filter(e=>e.type==='finish.repeat').map(e=>[e.count,e.hint]),
      [[2,true],[5,false],[3,false]]);
    assert.ok(!sent.some(e=>e.item?.type==='message'));
    start();call('fresh','key','{"key":"g"}');unit();
    assert.deepEqual(actions,[['fresh','key']]);
    voice.respond('fresh',{posted:true});ack('fresh',false);ack('fresh',true);
    start();call('single','finish');unit();
    assert.deepEqual(actions,[['fresh','key'],['single','finish']]);
  });
}

test('no duplicate correction on mixed, stale, pending, malformed or unsupported requests',t=>{
  for(const mode of ['mixed','typed','broken','array','hidden','gap','cancel','pending','legacy','unavailable']){
    let visible=true;
    const {voice,call,unit,sent,actions,ack}=session(t,'live-input',mode!=='legacy',()=>visible);
    voice.canRemind=mode!=='unavailable';
    if(mode==='pending'){call('old','key','{"key":"g"}');unit();voice.respond('old',{posted:true})}
    call('first','finish');
    if(mode==='hidden')visible=false;
    call('second','finish',mode==='typed'?'{"field":"private"}':mode==='array'?'[]':'{}');
    if(mode==='gap')voice.finishReview.invalidate();
    if(mode==='cancel')voice.event({type:'response.done',response:{status:'cancelled'}});
    if(mode==='mixed')call('action','key','{"key":"g"}');
    if(mode==='broken')call('invalid','finish','[');
    if(mode==='pending'){ack('old',false);ack('old',true)}
    unit();
    assert.deepEqual(actions,mode==='pending'?[['old','key']]:[],mode);
    assert.equal(sent.some(e=>e.item?.output&&JSON.parse(e.item.output).review),false,mode);
    assert.equal(sent.some(e=>e.item?.output?.includes('private')),false,mode);
  }
});

test('offline repeat counts keep pending, mixed and unfinished proposals separate',async()=>{
  const {audit}=require('../benchmarks/finish-audit.cjs');
  const call=(id,args={})=>({type:'tool_call',name:'finish',id,args});
  const unit=index=>({type:'unit.done',index});
  const ack=id=>({type:'tool.applied',id});
  assert.deepEqual(await audit([
    call('a'),call('b'),{type:'finish.repeat',hint:true},unit(0),
    call('c'),ack('a'),ack('b'),call('d'),unit(1),ack('c'),ack('d'),
    call('e'),{type:'argument.rejected',id:'f'},unit(2),ack('e'),ack('f'),
    call('g'),call('h',{field:'other'}),unit(3),call('i'),unit(4),call('j')
  ]),{units:5,finish:8,single:1,mixed:1,repeated:3,repeatedCalls:6,
    longest:2,possible:1,hints:1,unfinishedCalls:1,unfinishedFinish:1});
  await assert.rejects(audit([unit(1)]),/unordered/);
  await assert.rejects(audit([ack('unknown')]),/unmatched/);
});

test('no pending finish survives cancellation, cutoff, malformed or duplicate proposals',t=>{
  for(const mode of ['cancel','stop','malformed','duplicate','gap']){
    const {voice,call,unit,actions,sent}=session(t);
    call('a','finish');
    if(mode==='cancel')voice.event({type:'response.done',response:{status:'cancelled'}});
    if(mode==='stop')voice.end();
    if(mode==='gap')voice.finishReview.invalidate();
    if(mode==='malformed')call('b','key','[');
    if(mode==='duplicate')call('b','finish');
    unit();
    assert.deepEqual(actions,[],mode);
    assert.equal(sent.filter(e=>e.item?.call_id==='a').length,1);
  }
});

test('a mixed finish retires only unsubmitted input from its own native unit',async t=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const {SerialActions}=require('../FlagDive/plugins/computer/serial.cjs');
  const {barriers}=require('../FlagDive/plugins/computer/guards.cjs');
  for(const mode of ['lookup','queued','already posted','later batch','release','normal']){
    const {voice,call,unit,sent}=session(t);
    const controls=voice.tools=tools();
    const pi=createRuntime({plugins:[{id:'computer',tools:()=>controls}]});
    const signal=new AbortController().signal;
    const posted=[],started=Promise.withResolvers(),resume=Promise.withResolvers();
    let running,frame={id:1,stamp:'a',epoch:1};
    const serial=new SerialActions({signal,live:true,note(){},snapshot:()=>frame,
      refuse:()=>assert.fail('unexpected scheduling refusal'),
      async execute(id,name,args,generation,batch){
        try{
          await pi.dispatch({id,name,args,model:'fixture',signal,
            preflight:()=>barriers({batch,release:name==='release',fresh:true}),
            execute:async(data,update,authorize)=>{
              if(id==='initial'){
                if(mode==='already posted'||mode==='queued')posted.push(id);
                started.resolve();
                await resume.promise;
              }
              if(!posted.includes(id)){
                authorize();
                posted.push(id);
              }
              return {posted:true};
            }});
          voice.respond(id,{posted:true});
        }catch(e){
          assert.equal(e.message,'conflicting_actions');
          voice.respond(id,{posted:false,status:e.message});
        }
      }});
    voice.onCall=(id,name,args)=>{
      const task=serial.enqueue(id,name,args,voice.finishReview.batch);
      if(task)running=task;
    };
    if(mode==='release')call('initial','release');
    else call('initial','click','{"point":"320,450"}');
    await started.promise;
    if(mode==='later batch')unit();
    if(mode==='queued')call('second','key','{"key":"g"}');
    if(mode!=='normal')call('finish','finish');
    unit();
    frame={...frame,id:2};
    resume.resolve();
    await running;
    assert.deepEqual(posted,mode==='lookup'?[]:['initial'],mode);
    const replies=sent.filter(e=>e.item?.type==='function_call_output').map(e=>e.item);
    assert.equal(replies.length,mode==='normal'?1:mode==='queued'?3:2,mode);
    assert.equal(new Set(replies.map(r=>r.call_id)).size,replies.length);
    for(const item of replies)
      assert.equal(JSON.parse(item.output).posted,posted.includes(item.call_id),mode);
  }
});
