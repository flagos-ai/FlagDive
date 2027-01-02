'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {resolve}=require('../third_party/desktop-feedback/guard.cjs');
const {barriers,DecisionGuard,ScreenReview,OutcomeReview,observeWait}=require('../FlagDive/plugins/computer/guards.cjs');

test('a passive wait distinguishes a stable transition from a transient change',async()=>{
  const {signal}=new AbortController(),epoch={};
  const stamps=['initial','transient','initial','changed','changed'];
  const result=await observeWait(signal,{stamp:'initial',epoch},async()=>({stamp:stamps.shift(),epoch}));
  assert.equal(result.settled,true);
  assert.equal(result.samples,5);
  assert.equal(result.frame.stamp,'changed');
});

test('a passive wait cannot outlive its scope, cancellation or polling budget',async()=>{
  const ctrl=new AbortController(),before={stamp:'initial',epoch:1};
  const [bounded]=await Promise.all([
    observeWait(new AbortController().signal,before,()=>before),
    assert.rejects(observeWait(ctrl.signal,before,()=>({...before,epoch:2})),/scene_changed/),
    assert.rejects(observeWait(new AbortController().signal,before,()=>undefined),/scene_changed/),
    assert.rejects(observeWait(new AbortController().signal,{},()=>before),/missing_wait_origin/)
  ]);
  assert.ok(bounded.samples<=15&&bounded.samples>=1);
  assert.equal(bounded.settled,false);
  assert.equal(bounded.frame,before);
  let calls=0;
  await assert.rejects(observeWait(ctrl.signal,before,()=>{calls++;ctrl.abort();return before}),{name:'AbortError'});
  await assert.rejects(observeWait(ctrl.signal,before,()=>{calls++;return before}),{name:'AbortError'});
  assert.equal(calls,1);
});

test('a blocked capture cannot delay revocation or run the next poll',async()=>{
  const ctrl=new AbortController(),entered=Promise.withResolvers(),blocked=Promise.withResolvers();
  let calls=0;
  const next=observeWait(ctrl.signal,{stamp:'initial',epoch:1},signal=>{
    calls++;
    entered.resolve(signal);
    return blocked.promise;
  });
  const capture=await entered.promise;
  ctrl.abort();
  assert.equal(capture.aborted,true);
  const state=await Promise.race([next.then(()=>'returned',e=>e.name),
    new Promise(resolve=>setImmediate(()=>resolve('still waiting')))]);
  blocked.resolve({stamp:'late',epoch:1});
  assert.equal(state,'AbortError');
  assert.equal(calls,1);
});

test('uncertain and malformed outcome reports stop without granting any input or terminal authority',()=>{
  for(const state of ['uncertain','unavailable','invalid',true,undefined]){
    const review=new OutcomeReview();
    review.bind(state,'current');
    assert.equal(review.unresolved,true);
    for(const input of [{finish:true},{fail:true},{}])
      assert.throws(()=>review.check('current',input),/outcome_unverified/);
    review.observed('different');
    assert.throws(()=>review.check('different',{finish:true}),/outcome_unverified/);
    assert.throws(()=>review.bind('satisfied','current'),/lifecycle/);
  }
});
test('a conflict blocks the old claim until a new observation and spends the review once',()=>{
  const gate=new OutcomeReview();
  gate.bind('contradicted','old');
  assert.throws(()=>gate.check('other',{}),/scene_changed/);
  gate.observed('old');
  assert.throws(()=>gate.check('old',{finish:true}),/visible_conflict/);
  gate.check('old',{});
  gate.observed('new');
  assert.equal(gate.needsView,false);
  assert.equal(gate.needsCheck,false);
  assert.throws(()=>gate.bind('contradicted','new'),/lifecycle/);
  const closed=new OutcomeReview();
  closed.bind('satisfied','current');
  assert.throws(()=>closed.check('old',{finish:true}),/scene_changed/);
  assert.throws(()=>closed.check('current',{}),/terminal_review_only/);
  closed.check('current',{finish:true});
  assert.equal(JSON.stringify(closed),'{}');
});
const {EffectReview}=require('../FlagDive/plugins/computer/live-input.cjs');
const {DenialLoop}=require('../FlagDive/plugins/computer/serial.cjs');

test('changing pixels warrant one goal review only after distinct consumed results',()=>{
  const g=new DecisionGuard(),cmd={action:'key',key:'ArrowRight'};
  for(let n=0;n<8;n++){
    assert.equal(g.changed('a'+n,cmd,2),false);
    g.consumed('a'+n,2);
  }
  for(let n=3;n<=5;n++){
    assert.equal(g.changed('b'+n,cmd,n),false);
    g.consumed('b'+n,n);
    g.consumed('b'+n,n+1);
  }
  assert.equal(g.changed('next',cmd,5),true);
  assert.equal(g.changed('later',cmd,6),false);
  assert.equal(g.request(1,{idle:true},()=>({fresh:true})),undefined);
  assert.equal(g.canRetry,true);
  assert.equal(JSON.stringify(g),'{}');
});

test('a different input, stale receipt, long silence, or lost frame cancels repeat evidence',()=>{
  for(const reason of ['different','stale','gap','long','reminded']){
    const g=new DecisionGuard(),cmd={action:'click',at:[25,31]};
    for(let i=0;i<4;i++){
      assert.equal(g.changed(i,cmd,i),false);
      if(reason!=='stale')g.consumed(i,i);
    }
    if(reason==='different')g.changed('other',{action:'click',at:[25,30]},4);
    if(reason==='gap')g.resetSeries();
    if(reason==='reminded')assert.equal(g.request(1,{idle:true},()=>({fresh:true})).type,'rtc.remind');
    for(let n=0;n<4;n++)g.consumed(n,n);
    assert.equal(g.changed('next',cmd,reason==='long'?20:4),false,reason);
  }
});

test('a consumed short cycle gets one advisory without choosing the next action',()=>{
  const commands=[{action:'key',key:'ArrowUp'},{action:'click',at:[79,15]},
    {action:'move',at:[8,39]},{action:'key',key:'ArrowDown'}];
  for(const size of [2,3,4]){
    const g=new DecisionGuard();
    for(let i=0;i<size*3;i++){
      assert.equal(g.changed('p'+i,commands[i%size],i),false);
      g.consumed('denied'+i,i,'unit_'+i);
      g.consumed('p'+i,i+1,'unit_'+(i+1));
    }
    assert.equal(g.changed('check',commands[0],size*3),true);
    assert.equal(g.changed('later',commands[1],size*3+1),false);
    assert.equal(g.canRetry,true);
    assert.equal(g.request(1,{idle:true},()=>({fresh:true})),undefined);
    assert.equal(JSON.stringify(g),'{}');
  }
});

test('a cycle cannot bridge an unconfirmed action, a mismatched receipt, or a context boundary',()=>{
  const inputs=[{action:'move',at:[10,75]},{action:'move',at:[47,26]}];
  for(const mode of ['gap','late','unconfirmed','stale','coalesced','reordered','different','log-only']){
    const g=new DecisionGuard();
    for(let i=0;i<6;i++){
      const unit=mode==='coalesced'?1:i;
      assert.equal(g.changed(i,inputs[i%2],unit),false);
      if(mode==='log-only')continue;
      if(i===3&&mode==='unconfirmed')continue;
      const receipt=i===3&&mode==='stale'?1:unit;
      g.consumed(i,i===3&&mode==='reordered'?0:unit,'unit_'+receipt);
      if(i===3&&mode==='gap')g.resetSeries();
      if(i===4&&mode==='unconfirmed')g.consumed(3,4,'unit_4');
    }
    assert.equal(g.changed('next',mode==='different'?inputs[1]:inputs[0],mode==='late'?12:6),false,mode);
  }
});

test('a stable view can prompt one reassessment across tools only after separate applied receipts',()=>{
  const {receipt}=require('../FlagDive/solo/omni.cjs');
  const g=new DecisionGuard(),frame={epoch:2,stamp:'stable'};
  for(let i=0;i<4;i++){
    for(const action of ['key','drag']){
      assert.equal(g.effect(action+i,{action},i,false,frame,frame),undefined);
    }
    for(const action of ['key','drag'])g.consumed(action+i,i+1,'unit_'+(i+1));
  }
  const review=g.effect('new',{action:'move'},4,false,frame,frame);
  assert.equal(review,'no_visible_progress_reassess');
  const facts={action:'move',posted:true,status:'screen_unchanged',review};
  assert.equal(receipt(facts).review,review);
  for(const extra of [{status:'effect_unknown'},{status:'screen_changed'},{action:'finish'},{posted:false}]){
    assert.equal(receipt({...facts,...extra}).review,undefined);
  }
  assert.equal(g.canRetry,true);
  assert.equal(g.effect('later',{action:'move'},5,false,frame,frame),undefined);
  assert.equal(g.request(1,{idle:true},()=>({fresh:true})),undefined);
});

test('unchanged effects cannot bridge uncertain or changed views or a new generation',()=>{
  const frame={stamp:'stable',epoch:1};
  for(const cause of ['epoch','between','unknown','moving','lost','unapplied','reset']){
    const g=new DecisionGuard();
    for(let i=0;i<5;i++){
      const before={...frame},after={...frame};
      let changed=false;
      if(i===2){
        if(cause==='epoch')before.epoch=after.epoch=2;
        if(cause==='between')before.stamp=after.stamp='new';
        if(cause==='unknown')changed=undefined;
        if(cause==='moving')changed=true;
        if(cause==='lost')after.stamp='later';
        if(cause==='reset')g.resetSeries();
      }
      assert.equal(g.effect(i,{action:'key'},i,changed,before,after),undefined,cause);
      if(cause!=='unapplied'||i!==2)g.consumed(i,i,'unit_'+i);
    }
  }
});

test('replay counts effects up to result and does not export commands',()=>{
  const {replay}=require('./replay-reviews.cjs');
  const events=Array.from({length:9},(_,i)=>[
    {type:'input.request',id:i,action:'type',text:'private'+i%2},
    {type:'input.posted',id:i},{type:'input.review',changed:true,id:i,ms:i*1000},
    {type:'tool.applied',id:i,unit_id:'unit_'+i},{type:'unit.done'}
  ]).flat();
  assert.throws(()=>replay(events),/Incomplete/);
  events.push({type:'result'},{type:'input.posted'});
  assert.deepEqual(replay(events),{unit:9,posted:9,changed:9,applied:9,advisory:{post:7,ms:6000}});
  assert.equal(replay([{type:'decision.request',retry:false},...events]).advisory,null);
  assert.throws(()=>replay(events.slice(1)),/Unmatched/);
});

test('a still-view replay requires matching captured and delivered frames',()=>{
  const {replay}=require('./replay-reviews.cjs');
  const events=Array.from({length:5},(_,id)=>[
    {type:'capture',id,epoch:1,stamp:'fixed'},{type:'frame',capture_id:id},
    {type:'input.request',id,action:'move',at:[id,0]},{type:'input.posted',id},
    {type:'input.review',id,changed:false,from:id,ms:1000*id},
    {type:'tool.applied',id,unit_id:'unit_'+id},{type:'unit.done'}
  ]).flat().concat({type:'result'});
  assert.equal(replay(events).advisory,null);
  assert.deepEqual(replay(events,true).advisory,{post:5,ms:4000,hint:'no_visible_progress_reassess'});
  events.find(e=>e.type==='frame'&&e.capture_id===2).capture_id=99;
  assert.equal(replay(events,true).advisory,null);
});

test('a changed-screen review requires confirmed delivery and a constant value',()=>{
  const {receipt}=require('../FlagDive/solo/omni.cjs');
  const r={posted:true,status:'screen_changed',review:'check_goal',action:'key'};
  assert.equal(receipt(r).review,'check_goal');
  for(const override of [{posted:false},{review:'invented'},{status:'effect_unknown'}])
    assert.equal(receipt({...r,...override}).review,undefined);
});

test('only a consumed unchanged pointer can challenge a finish, once per context',()=>{
  const same={posted:true,status:'screen_unchanged',action:'click'};
  for(const action of ['click','double_click','right_click','drag_to','drag']){
    const check=new ScreenReview();
    check.sent('first',{...same,action});
    check.consumed('elsewhere');
    assert.equal(check.reviewFinish(),false);
    check.consumed('first');
    check.sent('wait',{...same,action:'wait'});
    assert.equal(check.reviewFinish(),false);
    check.consumed('wait');
    assert.equal(check.reviewFinish(),true);
    check.sent('next',same);
    check.consumed('next');
    assert.equal(check.reviewFinish(),false);
    assert.equal(JSON.stringify(check),'{}');
  }
  for(const override of [{action:'wait',status:'screen_changed'},{action:'key'},
                         {action:'type',status:'field_pending'},{status:'effect_unknown'}]){
    const check=new ScreenReview();
    check.sent('first',same);check.consumed('first');
    check.sent('intervening',{...same,...override});check.consumed('intervening');
    assert.equal(check.reviewFinish(),false);
  }
});

test('repeated waits can ask for review without changing the action or its outcome',()=>{
  const {receipt}=require('../FlagDive/solo/omni.cjs');
  const g=new ScreenReview(),wait={action:'wait',posted:true,status:'screen_unchanged'};
  g.sent('one',wait);
  g.consumed('unrelated');
  assert.equal(g.sent('two',wait),undefined);
  g.consumed('one');
  g.consumed('two');
  const review=g.sent('three',wait);
  assert.equal(review,'check_goal');
  assert.equal(receipt({...wait,review}).review,review);
  for(const override of [{action:'click'},{posted:false},{status:'effect_unknown'},{review:'arbitrary'}])
    assert.equal(receipt({...wait,review,...override}).review,undefined);
  g.consumed('three');
  assert.equal(g.sent('four',wait),undefined);
  assert.equal(g.reviewFinish(),false);
});

test('a stalled batch stays eligible through its own boundary only',()=>{
  const loop=new DenialLoop(),guard=new DecisionGuard();
  const receive=(id,pending)=>guard.request(1,{cycle:loop.consumed(id,5,'batch-5')},
    ()=>({pending,fresh:true}));
  guard.rejected(1);
  for(let unit=3;unit<=5;unit++){
    loop.rejected(String(unit),'key',{key:'x'},'invalid input');
    if(unit<5)assert.equal(loop.consumed(String(unit),unit,'batch-'+unit),false);
  }
  assert.equal(receive('5',true),undefined);
  assert.equal(loop.atBoundary(5,'batch-6'),false);
  assert.equal(loop.atBoundary(6,'batch-5'),false);
  assert.equal(loop.atBoundary(5,'batch-5'),true);
  assert.equal(receive('other',false).type,'rtc.retry');
  assert.equal(receive('duplicate',false),undefined);
  assert.equal(loop.consumed('later',5,'batch-6'),undefined);
  assert.equal(loop.consumed('later',6,'batch-5'),undefined);
  loop.reset();
  assert.equal(loop.atBoundary(5,'batch-5'),false);
  assert.equal(loop.consumed('old',5,'batch-5'),undefined);
});

test('a repeated denial can carry the one retry without competing with an in-flight proposal',()=>{
  const loop=new DenialLoop(),guard=new DecisionGuard();
  const {receipt}=require('../FlagDive/solo/omni.cjs');
  const reject=(id,unit,label='a',reason='scene_changed')=>
    loop.rejected(id,'click',{target:label},reason,unit);
  guard.rejected(3);
  for(let i=0;i<4;i++){
    assert.equal(reject('x'+i,i,i%2?'b':'a'),false);
    loop.consumed('x'+i,i,'unit_'+i);
  }
  assert.equal(loop.atBoundary(3,'unit_3'),true);
  const review=(generation,state)=>guard.request(generation,{cycle:true,receipt:true},
    ()=>({fresh:true,...state}));
  assert.equal(reject('new',3,'c'),false);
  assert.equal(reject('unconfirmed',3,'a','posting_unknown'),undefined);
  assert.equal(reject('expired',8),false);
  assert.equal(reject('again',4),true);
  assert.equal(review(4),undefined);
  for(const state of [{pending:true},{batch:{conflict:true}},{unseen:true},{fresh:false},{closed:true}])
    assert.equal(review(3,state),undefined);
  assert.equal(guard.canRetry,true);
  const hint=review(3);
  assert.deepEqual(hint,{review:'check_goal',owner:'recovery',retry:true});
  const ack={posted:false,status:'scene_changed',review:hint.review};
  assert.deepEqual(receipt(ack),ack);
  for(const status of ['rejected','cancelled','effect_unknown','stale','await_fresh_view','conflicting_actions'])
    assert.equal(receipt({...ack,status}).review,undefined);
  assert.deepEqual(receipt({...ack,status:'posting_unknown'}),{status:'posting_unknown'});
  assert.equal(receipt({...ack,review:'arbitrary'}).review,undefined);
  assert.equal(review(3),undefined);
  assert.equal(guard.request(3,{cycle:true},()=>({fresh:true})),undefined);
  assert.equal(guard.request(3,{idle:true},()=>({fresh:true})).type,'rtc.remind');
  loop.reset();
  assert.equal(reject('after progress',4),false);
});

test('a queued duplicate defers only the advisory, never a refusal, release or fresh alternative',async()=>{
  const {SerialActions}=require('../FlagDive/plugins/computer/serial.cjs');
  const {receipt}=require('../FlagDive/solo/omni.cjs');
  for(const mode of ['repeat','alternative','release','cancel','gap','conflict']){
    const loop=new DenialLoop(),guard=new DecisionGuard(),sent=[],posted=[];
    const args={key:'x'},reason='repeated_without_change';
    const frame={stamp:'screen',epoch:1,id:5};
    for(let i=0;i<3;i++){
      loop.rejected('p'+i,'key',args,reason,i);
      loop.consumed('p'+i,i+1,'unit_'+(i+1));
    }
    guard.rejected(0);
    const gate=Promise.withResolvers(),cancel=new AbortController();
    const serial=new SerialActions({live:true,signal:cancel.signal,snapshot:()=>({...frame}),note(){},
      refuse:id=>sent.push([id,{posted:false,status:'rejected'}]),
      async execute(id,name,data,generation,batch){
        if(id==='head')await gate.promise;
        if(name==='release'||data.key!=='x'){
          loop.reset();guard.posted();posted.push(id);return;
        }
        const cycle=loop.rejected(id,name,data,reason,3,serial.queue[0]);
        const hint=guard.request(generation,{cycle,receipt:true},()=>({fresh:true,batch}));
        sent.push([id,receipt({posted:false,status:reason,review:hint?.review})]);
      }});
    const running=serial.enqueue('head','key',args);
    if(mode==='release')serial.enqueue('next','release',{});
    else serial.enqueue('next','key',mode==='alternative'?{key:'y'}:args);
    if(mode==='alternative')frame.id++;
    gate.resolve();
    await running;
    if(mode==='release'||mode==='alternative'){
      assert.deepEqual(sent[0],['head',{posted:false,status:reason,review:'check_goal'}]);
      assert.deepEqual(posted,['next']);
      assert.equal(loop.stalled,false);
      continue;
    }
    assert.deepEqual(sent[0],['head',{posted:false,status:reason}]);
    assert.equal(guard.canRetry,true);
    assert.deepEqual(sent[1],['next',{posted:false,status:'rejected'}]);
    if(mode==='gap'){serial.invalidate();loop.reset()}
    if(mode==='cancel')cancel.abort();
    await serial.enqueue('tail','key',args,{conflict:mode==='conflict'});
    assert.deepEqual(sent.filter(([,r])=>r.review).map(([id])=>id),mode==='repeat'?['tail']:[]);
    assert.equal(guard.canRetry,mode!=='repeat');
    assert.equal(loop.consumed('head',4,'unit_4'),mode==='gap'?undefined:true);
    assert.deepEqual(posted,[]);
  }
});

test('an always busy queue can defer an eligible denial at most once per series',()=>{
  const loop=new DenialLoop(),args={kind:'click',point:'10,20'},next={name:'pointer',args:{point:'10,20',kind:'click'}};
  for(let pass=0;pass<2;pass++){
    for(let i=0;i<6;i++){
      const id=pass+'-'+i;
      assert.equal(loop.rejected(id,'pointer',args,'scene_changed',i,next),i>=4);
      loop.consumed(id,i+1,'unit_'+(i+1));
    }
    loop.reset();
  }
});

test('a stop suppresses every hint and retains the highest priority owner',()=>{
  const a={action:'inject',owner:'a',category:'decision',reason:'x'};
  const b={...a,owner:'b',reason:'y'},c={...b,category:'display'};
  const facts={pending:true,fresh:false,unseen:true};
  assert.deepEqual(resolve([a,b,c]).hints,[a,c]);
  assert.deepEqual(resolve([a,...barriers(facts),c]),{action:'block',owner:'delivery',reason:'receipt_pending'});
  const stale=barriers({...facts,retired:true,closed:true});
  assert.deepEqual(resolve([a,...barriers(facts),...stale,c]),
    {action:'escalate',owner:'session',reason:'session_closed'});
  assert.equal(resolve(barriers({fresh:true})).action,'allow');
  assert.throws(()=>resolve([{action:'override',owner:'a',reason:'please'}]),/Invalid/);
  assert.throws(()=>resolve(Promise.resolve([])),/synchronous/);
});

test('refusal wins over idle once, after the model has seen a post-input frame',()=>{
  const guard=new DecisionGuard(),due={idle:true,cycle:true};
  const review=new EffectReview({epoch:1,stamp:'before',serial:6},9);
  const request=state=>guard.request(4,due,()=>({fresh:true,unseen:!review.covered(1,10,20),...state}));
  guard.rejected(4);
  review.observe({epoch:1,stamp:'after',serial:9},14);
  assert.equal(request(),undefined);
  review.observe({epoch:1,stamp:'after',serial:10},15);
  for(const state of [{closed:true},{pending:true},{fresh:false},{retired:true}])
    assert.equal(request(state),undefined);
  assert.equal(guard.canRetry,true);
  assert.deepEqual(request(),{type:'rtc.retry',owner:'recovery',retry:true});
  assert.equal(guard.canRetry,false);
  assert.deepEqual(request(),{type:'rtc.remind',owner:'idle',retry:false});
  guard.rejected(4);
  assert.equal(request(),undefined);
});

test('old refusals cannot arm recovery after takeover or a new input',()=>{
  const guard=new DecisionGuard();
  const cycle=()=>guard.request(2,{cycle:true,idle:false},()=>({fresh:true}));
  guard.rejected(1);
  assert.equal(cycle(),undefined);
  guard.rejected(2);
  guard.posted();
  assert.equal(cycle(),undefined);
  guard.rejected(2);
  assert.equal(cycle().type,'rtc.retry');
  assert.equal(cycle(),undefined);
});

test('a denied input warrants one finish review, never another action or a second retry',()=>{
  const g=new DecisionGuard();
  g.rejected(3); // A conflicting finish alone is not a failed input.
  assert.equal(g.reviewFinish(3),false);
  g.rejected(3,'a');
  g.consumed('a',1);
  assert.equal(g.reviewFinish(4),false);
  g.posted();
  assert.equal(g.reviewFinish(3),false);
  g.rejected(4,'b');
  g.consumed('b',2);
  assert.equal(g.reviewFinish(4),true);
  g.rejected(4);
  assert.equal(g.reviewFinish(4),false);
  assert.equal(g.request(4,{cycle:true},()=>({fresh:true})),undefined);
  const prior=new DecisionGuard();
  prior.rejected(5,'c');
  prior.consumed('c',3);
  assert.equal(prior.request(5,{cycle:true},()=>({fresh:true})).type,'rtc.retry');
  assert.equal(prior.reviewFinish(5),false);
});

test('a boundary cue may pass only sent unposted duplicates, never unresolved inputs',()=>{
  const d=new DenialLoop();
  const refuse=(id,key='v')=>d.rejected(id,'key',{key},'repeated_without_change',3);
  const calls=new Map([['older','applied'],['duplicate','sent']]);
  const check=()=>d.onlyDeniedRepeats(3,'unit_3',calls);
  for(let unit=1;unit<=3;unit++){
    refuse('denied'+unit);
    d.consumed('denied'+unit,unit,'unit_'+unit);
    assert.equal(check(),false);
  }
  refuse('duplicate');
  assert.equal(check(),true);
  assert.equal(calls.get('duplicate'),'sent');
  assert.equal(d.onlyDeniedRepeats(2,'unit_3',calls),false);
  assert.equal(d.onlyDeniedRepeats(3,'unit_2',calls),false);
  for(const state of ['unconfirmed','queued','waiting','unknown','applied']){
    calls.set('duplicate',state);
    assert.equal(check(),false,state);
  }
  calls.set('duplicate','received');
  assert.equal(check(),true);
  calls.set('other','sent');
  assert.equal(check(),false);
  refuse('other','p');
  assert.equal(check(),false);
  calls.set('other','applied');
  assert.equal(check(),true);
  d.reset();
  assert.equal(check(),false);
});

test('a consumed inline retry cannot hide a later failed input at finish',()=>{
  for(const mode of ['later','same unit','posted','rotated','missing','unrelated','early','bad cue','bad ack','gap']){
    const g=new DecisionGuard();
    const cue={receipt:true,cycle:true,id:'hint'};
    g.rejected(0,'prior',1);
    g.consumed('prior',2,'unit_2');
    assert.equal(g.request(0,cue,()=>({fresh:true})).review,'check_goal');
    g.rejected(0,'hint',2);
    if(mode!=='missing')g.consumed('hint',3,mode==='bad cue'?'unit_2':'unit_3');
    assert.equal(g.reviewFinish(0),false);
    g.rejected(0,'later',mode==='same unit'?3:4);
    const unit=mode==='early'?4:5;
    g.consumed(mode==='unrelated'?'other':'later',unit,mode==='bad ack'?'unit_4':'unit_'+unit);
    if(mode==='posted')g.posted();
    if(mode==='rotated')g.responseEnded(0,1);
    assert.equal(g.reviewFinish(['rotated','gap'].includes(mode)?1:0),mode==='later',mode);
    assert.equal(g.canRetry,false);
    assert.equal(g.request(0,cue,()=>({fresh:true})),undefined);
    if(mode==='later'){
      g.rejected(0,'third',6);
      g.consumed('third',7,'unit_7');
      assert.equal(g.reviewFinish(0),false);
    }
  }
});

test('response rotation retains a consumed refusal as a finish check only',()=>{
  for(const mode of ['same task','late receipt','unrelated receipt','new input','takeover']){
    const guard=new DecisionGuard();
    guard.rejected(2,'input-a');
    if(mode!=='late receipt')guard.consumed(mode==='unrelated receipt'?'other':'input-a',12);
    if(mode!=='takeover')guard.responseEnded(2,3);
    if(mode==='late receipt')guard.consumed('input-a',13);
    if(mode==='new input')guard.posted();
    assert.equal(guard.request(3,{cycle:true},()=>({fresh:true})),undefined);
    assert.equal(guard.reviewFinish(3),mode==='same task',mode);
  }
});

test('finish review needs a later capture inside the next decision, even with unchanged pixels',()=>{
  const {FrameBoundary}=require('../FlagDive/plugins/computer/live-input.cjs');
  const guard=new DecisionGuard();
  guard.rejected(1,'missing');
  guard.consumed('missing',4);
  assert.equal(guard.reviewFinish(1),true);
  const review=new FrameBoundary(19);
  review.observe({serial:19,stamp:'same'},50);
  assert.equal(review.covered(5,10,60),false);
  review.observe({serial:20,stamp:'same'},60);
  assert.equal(review.covered(5,10,61),false);
  assert.equal(review.covered(6,10,60),false);
  assert.equal(review.covered(6,10,61),true);
  assert.equal(guard.reviewFinish(1),false);
});
