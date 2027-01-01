'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {SplitTurn}=require('./split-turn.cjs');
const lane=(label)=>({state:'response',protocol_errors:[],delegations:[label]});
const init=()=>new SplitTurn(()=>{});
test('an old task cannot execute across a boundary without affirmative control',()=>{
  const t=init();
  t.consume({seq:0,lanes:{goal:lane('requested edit')}});
  const old=t.take(false);
  assert(t.current(old));
  t.boundary(1,480);
  assert(!t.current(old));
  assert(t.held&&t.muted);
  assert.equal(t.take(false),undefined);
  t.consume({seq:1,lanes:{control:lane('静音继续')}});
  const fresh=t.take(false);
  assert(t.current(fresh)&&!t.current(old)&&t.muted);
  assert.deepEqual(fresh.goals,old.goals);
  assert.equal(t.take(false),undefined);
});
test('allow a late goal after ack, but not speech text, duplicate or open fragments',()=>{
  const t=init();
  t.boundary(0,0);
  t.consume({seq:0,lanes:{control:lane('附和。')},delegations:['voice']});
  assert(!t.muted);
  assert(!t.take(false));
  t.consume({seq:1,lanes:{goal:{state:'response',text:'cmd',delegations:[]}}});
  assert(!t.take(false));
  t.consume({seq:2,lanes:{goal:lane('task')}});
  assert(!t.take(true));
  assert.equal(t.take(false).goals[0],'task');
  assert.throws(()=>t.consume({seq:3,lanes:{goal:lane('again')}}));
});
test('cancellation, change, pause, unbound and unknown control never release a pending goal',()=>{
  for(const label of ['取消','暂停','修改','待确认','静音继续，取消','unknown']){
    const t=init();
    t.boundary(0,0);
    t.consume({seq:0,lanes:{goal:lane('task'),control:lane(label)}});
    assert(!t.take(false));
    assert(t.muted);
  }
  assert.throws(()=>init().consume({seq:0,lanes:{control:lane('附和')}}));
  assert.throws(()=>init().consume({seq:0,lanes:{goal:{...lane('edit'),protocol_errors:['bad']}}}));
});
test('a feedback decision must cover the endpoint, including a buffered early packet',()=>{
  const t=new SplitTurn(()=>{},true);
  assert.throws(()=>t.quiet(0));
  t.boundary(0,0);
  t.consume({seq:0,lanes:{goal:lane('job'),control:lane('附和')}});
  assert(!t.take(false));
  assert.deepEqual(t.quiet(2),{type:'quiet',seq:2});
  assert.throws(()=>t.quiet(3));
  t.consume({seq:1,lanes:{control:lane('静音继续')}});
  assert(!t.take(false));
  t.consume({seq:2,lanes:{control:lane('静音继续')}});
  assert(!t.take(true));
  assert.equal(t.take(false).intent,'mute');
  assert(!t.take(false));
});
test('one closed natural control binds one Venus decision and a fresh ticket',()=>{
  for(const intent of ['mute','ack','pause','hold','cancel','revise']){
    const t=new SplitTurn(()=>{},true,true);
    t.consume({seq:0,lanes:{goal:lane('old task')}});
    const old=t.take(false);
    t.boundary(1,0);
    t.quiet(2);
    t.consume({seq:1,lanes:{}});
    const pending=t.consume({seq:2,lanes:{control:lane('natural control')}});
    assert(!t.take(false)&&!t.current(old));
    assert.throws(()=>t.resolve({...pending},intent));
    t.resolve(pending,intent);
    assert.throws(()=>t.resolve(pending,intent));
    assert.equal(!!t.take(false),['mute','ack'].includes(intent));
    assert(!t.take(false));
  }
});
test('a delayed pre-quiet control or a wait mislabeled as ack cannot resume the original task',()=>{
  for(const origin of [0,1,3]){
    const t=new SplitTurn(()=>{},true,true,true);
    t.boundary(0,0);
    t.consume({seq:0,lanes:{goal:lane('task')}});
    t.quiet(1);
    const push=()=>t.consume({seq:1,lanes:{control:{...lane('等待用户的下一条指令'),origin}}});
    if(origin===3)assert.throws(push,/origin/);
    else if(origin===0)assert(!push());
    else assert.equal(t.resolve(push(),'ack'),'hold');
    assert(!t.take(false));
  }
});
test('a verified work-only continuation never reopens speech or releases more than one ticket',()=>{
  const t=new SplitTurn(()=>{},true,true);
  t.boundary(0,0);
  t.quiet(0);
  const token=t.consume({seq:0,lanes:{goal:lane('original'),control:lane('continue')}});
  assert.equal(t.resolve(token,'carry'),'carry');
  assert(t.muted);
  assert.deepEqual(t.take(false).goals,['original']);
  assert(t.muted&&!t.take(false));
});

test('aligned control cannot authorize until the shifted input covers quiet',()=>{
  for(const offset of [-320,0,320,3200,6080]){
    const s=new SplitTurn(()=>{},true,true,false,true);
    s.boundary(1,offset);
    assert.throws(()=>s.quiet(2));
    assert.deepEqual(s.quiet(2,3200),{type:'quiet',seq:2,offset:3200});
    assert.equal(s.endpoint,offset>0&&offset<=3200?3:2);
    const call={state:'response',delegations:['附和'],protocol_errors:[]};
    for(let i=0;i<s.endpoint;i++){
      assert.equal(s.consume({seq:i,lanes:i===2?{control:call}:{}}),undefined);
    }
    assert(s.held);
  }
});

test('invalid split messages report only the affected lane and counts',()=>{
  for(const key of ['goal','control']){
    for(const change of [{protocol_errors:['payload']},{protocol_errors:'raw'},{delegations:'raw'},
                        {delegations:['payload','extra']},{delegations:[' ']}]){
      const events=[];
      const turn=new SplitTurn((event,fields)=>events.push({event,...fields}));
      if(key==='control')turn.boundary(0,0);
      assert.throws(()=>turn.consume({seq:0,lanes:{[key]:{...lane('private'),...change}}}),/Invalid decision/);
      assert.equal(events.length,1);
      assert.equal(events[0].event,'lane.rejected');
      assert.equal(events[0].lane,key);
      assert(!/payload|private|raw/.test(JSON.stringify(events)));
      assert.equal(turn.take(false),undefined);
    }
  }
});

test('the tail budget is distinct from a parser error and both retire pending authority',()=>{
  for(const [code,tail,reason] of [['Unsettled endpoint',2,'tail-limit'],['private',1,'protocol']]){
    const log=[];
    const t=new SplitTurn((key,d)=>log.push({key,...d}),true,true,false,true,true);
    t.consume({seq:0,lanes:{goal:lane('job')}});
    const old=t.take(false);
    t.boundary(1,0);
    t.quiet(1,0);
    const pending=t.consume({seq:1,lanes:{control:lane('new decision')}});
    assert.throws(()=>t.consume({seq:2,lanes:{control:{state:'response',tail,delegations:[],protocol_errors:[code]}}}));
    assert.deepEqual(log.at(-1),{key:'lane.rejected',seq:2,lane:'control',tail,reason,errors:1,calls:0});
    assert.throws(()=>t.resolve(pending,'mute'));
    assert(!t.current(old)&&!t.take(false));
  }
});

test('pause before first dispatch can only be cleared by a fresh work grant',()=>{
  for(const intent of ['carry','ack','hold','revise','cancel','mute']){
    const t=new SplitTurn(()=>{},true,true,false,true,true,true);
    t.boundary(0,0);
    t.quiet(0,0);
    const pause=t.consume({seq:0,lanes:{goal:lane('job'),control:lane('pause')}});
    t.resolve(pause,'pause');
    assert(t.paused&&t.muted&&!t.current(null)&&!t.take(false));
    t.boundary(1,0);
    assert.throws(()=>t.resolve(pause,'carry'));
    t.quiet(1,0);
    const ticket=t.consume({seq:1,lanes:{control:lane('new control')}});
    t.resolve(ticket,intent);
    assert(!t.take(true));
    const grant=t.take(false);
    assert.equal(Boolean(grant),intent==='carry');
    if(grant){
      assert(t.current(grant)&&t.muted);
      assert.deepEqual(grant.goals,['job']);
      assert(!t.take(false));
    }else assert.throws(()=>t.boundary(2,0));
  }
});
test('the deferred goal path cannot repeat an already issued action',()=>{
  const t=new SplitTurn(()=>{},true,true,false,true,true,true);
  t.consume({seq:0,lanes:{goal:lane('job')}});
  const grant=t.take(false);
  assert(t.current(grant));
  t.boundary(1,0);t.quiet(1,0);
  t.resolve(t.consume({seq:1,lanes:{control:lane('wait')}}),'pause');
  assert(!t.paused&&!t.take(false)&&!t.current(grant));
  assert.throws(()=>t.boundary(2,0));
});
test('saved task requires a distinct regrant, even when the next utterance sounds positive',()=>{
  for(const intent of ['carry','ack','mute','hold','revise','cancel']){
    const session=new SplitTurn(()=>{},true,true,false,true,true,true,true);
    session.consume({seq:0,lanes:{goal:lane('first task')}});
    const old=session.take(false);
    assert(old&&!old.restoring);
    function hear(seq,label,intent){
      session.boundary(seq,0);session.quiet(seq,0);
      const ticket=session.consume({seq,lanes:{control:lane(label)}});
      session.resolve(ticket,intent);
      assert(!session.current(old));
      return ticket;
    }
    const p=hear(1,'pause','pause');
    assert(session.paused&&!session.take(false));
    hear(2,'new grant',intent);
    assert.throws(()=>session.resolve(p,'carry'));
    const next=session.take(false);
    assert.equal(Boolean(next),intent==='carry');
    if(next)assert(next.restoring&&next.original===old.original&&session.current(next));
    assert(!session.take(false));
  }
});

test('a supported assent while paused neither reactivates nor loses the task',()=>{
  const s=new SplitTurn(()=>{},true,true,false,true,true,true,true);
  s.consume({seq:0,lanes:{goal:lane('ordered job')}});
  const initial=s.take(false);
  function hear(seq,intent){
    s.boundary(seq,0);s.quiet(seq,0);
    return s.resolve(s.consume({seq,lanes:{control:lane('intent')}}),intent);
  }
  assert.equal(hear(1,'pause'),'pause');
  assert.equal(hear(2,'ack'),'pause');
  assert(s.paused&&!s.take(false)&&!s.current(initial)&&s.muted);
  assert.equal(hear(3,'carry'),'carry');
  const confirmed=s.take(false);
  assert(confirmed.restoring&&confirmed.original===initial.original&&!s.current(initial));
  assert(!s.take(false));
});

test('a missed control preserves only a pre-existing pause, never an action',()=>{
  for(const reply of ['carry','cancel','hold','ack','error']){
    const s=new SplitTurn(()=>{},true,true,false,true,true,true,true,true);
    s.consume({seq:0,lanes:{goal:lane('original')}});
    const old=s.take(false);
    const hear=(seq,event)=>{
      s.boundary(seq,0);
      s.quiet(seq,0);
      return s.consume({seq,lanes:{control:event}});
    };
    const first=hear(1,lane('wait'));
    s.resolve(first,'pause');
    const invalid={state:'response',delegations:[],protocol_errors:['unclosed_delegation_at_turn_end']};
    assert.equal(hear(2,invalid),'clarify');
    assert(s.paused&&s.muted&&!s.current(old)&&!s.take(false));
    assert.throws(()=>s.resolve(first,'carry'));
    if(reply==='error')assert.throws(()=>hear(3,invalid));
    else s.resolve(hear(3,lane('new')),reply);
    const renewed=s.take(false);
    assert.equal(!!renewed,reply==='carry');
    if(renewed)assert(renewed.restoring&&renewed.original===old.original);
    assert(!s.current(old)&&!s.take(false));
  }
});

test('unsettled first speech cannot synthesize a pause or a new grant',()=>{
  const s=new SplitTurn(()=>{},true,true,false,true,true,true,true,true);
  s.consume({seq:0,lanes:{goal:lane('original')}});
  const old=s.take(false);
  s.boundary(1,0);
  s.quiet(1,0);
  assert.throws(()=>s.consume({seq:1,lanes:{control:{state:'response',delegations:[],
    protocol_errors:['Unsettled endpoint']}}}));
  assert(!s.current(old)&&!s.take(false)&&!s.paused);
});

test('even during pause a corrupt or early message cannot request clarification',()=>{
  for(const kind of ['no-endpoint','early','commands','bad-code','duplicate','ordinary']){
    const s=new SplitTurn(()=>{},true,true,false,true,true,true,true,true);
    s.consume({seq:0,lanes:{goal:lane('task')}});
    const initial=s.take(false);
    s.boundary(1,0);
    s.quiet(1,0);
    s.resolve(s.consume({seq:1,lanes:{control:lane('pause')}}),'pause');
    s.boundary(2,0);
    if(kind!=='no-endpoint')s.quiet(kind==='early'?3:2,0);
    const errors=['Unsettled endpoint'];
    if(kind==='duplicate')errors.push(errors[0]);
    if(kind==='bad-code')errors[0]='unexpected';
    const invalid={state:'response',delegations:kind==='commands'?['edit']:[],protocol_errors:errors};
    assert.throws(()=>s.consume({seq:2,lanes:{[kind==='ordinary'?'goal':'control']:invalid}}));
    assert(!s.current(initial)&&!s.take(false));
  }
});

test('only an empty, bound guard veto may preserve a paused task',()=>{
  for(const [veto,delta,calls,valid] of [
    ['overlap',0,[],true],['expired',2,[],true],['expired',1,[],false],
    ['overlap',0,['continue'],false],['unknown',0,[],false]
  ]){
    const s=new SplitTurn(()=>{},true,true,false,true,true,true,true,true);
    s.consume({seq:0,lanes:{goal:lane('original')}});
    const old=s.take(false);
    s.boundary(1,0);
    s.quiet(1,0);
    s.resolve(s.consume({seq:1,lanes:{control:lane('pause')}}),'pause');
    s.boundary(2,0);
    s.quiet(2,0);
    for(let i=0;i<delta;i++)s.consume({seq:2+i,lanes:{}});
    const receive=()=>s.consume({seq:2+delta,lanes:{control:{veto,delegations:calls,protocol_errors:[]}}});
    if(valid)assert.equal(receive(),'clarify');
    else assert.throws(receive);
    assert(!s.current(old)&&!s.take(false)&&s.muted);
  }
});
