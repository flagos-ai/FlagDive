'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {session,command,decide,declarations}=require('../benchmarks/verified.cjs');
const {model}=require('../FlagDive/solo/realtime.cjs');

test('only isolated audit mode defers the timeout signal until a clean drain',async()=>{
  const {closeEpisode}=require('../benchmarks/verified.cjs');
  for(const mode of ['default','evaluated','audit','cancel','drain-error']){
    const events=[],ctl=new AbortController(),pipe={end:msg=>events.push(msg?JSON.parse(msg):'eof')};
    const actor={async finish(jpeg){
      events.push(jpeg);
      if(mode==='cancel')ctl.abort();
      return {errors:Number(mode==='drain-error')};
    }};
    const closing=closeEpisode(actor,'drain',pipe,ctl.signal,mode!=='evaluated',2,mode!=='default');
    if(['cancel','drain-error'].includes(mode)){
      await assert.rejects(closing,/abort|incomplete drain/i);
      assert.deepEqual(events,['drain']);
    }else{
      await closing;
      const stop={step:2,stop:true};
      assert.deepEqual(events,mode==='default'?[stop,'drain']:mode==='audit'?['drain',stop]:['eof','drain']);
    }
  }
});

test('late terminal checks cannot commit after cancellation',async()=>{
  const {terminalResult}=require('../benchmarks/verified.cjs');
  const {getEventListeners}=require('node:events');
  const ctl=new AbortController(),ok=new AbortController();
  const row={status:'timeout',reward:0,timeout_check:1};
  let finish;
  const pending=terminalResult(()=>new Promise(resolve=>{finish=resolve}),ctl.signal);
  ctl.abort(Error('cancelled during settlement'));
  await assert.rejects(pending,/cancelled during settlement/);
  finish(row);
  await assert.rejects(terminalResult(()=>assert.fail('already aborted'),ctl.signal),/cancelled/);
  assert.deepEqual(await terminalResult(async()=>row,ok.signal),row);
  assert.equal(getEventListeners(ok.signal,'abort').length,0);
});

test('timeout diagnostics require a separate explicit profile',()=>{
  const {profileFor}=require('../benchmarks/verified.cjs');
  const key='FD_OSWORLD_TIMEOUT_AUDIT',before=process.env[key];
  try{
    delete process.env[key];
    assert.equal(profileFor().timeoutAudit,false);
    process.env[key]='1';
    assert.equal(profileFor().timeoutAudit,true);
    process.env[key]='yes';
    assert.throws(()=>profileFor(),/Invalid timeout audit/);
  }finally{
    if(before===undefined)delete process.env[key];
    else process.env[key]=before;
  }
});

test('diagnostic pointer shapes carry no argument values or executable guesses',()=>{
  const {proposalInfo}=require('../benchmarks/verified.cjs');
  for(const [args,shape] of [
    [{point:'sensitive'},'missing_kind'],
    [{kind:[]},'non_string_kind'],
    [{kind:'sensitive',point:'500,500'},'unknown_kind'],
    [{kind:'click'},'missing_point'],
    [{kind:'move',point:'sensitive'},'invalid_point'],
    [{kind:'drag_to',point:'200,400',sensitive:'sensitive'},'extra_fields'],
    [{kind:'double_click',point:'0,1000'},'valid']
  ]){
    const input={id:'a',name:'pointer',args},copy=structuredClone(input);
    assert.deepEqual(proposalInfo(input),{id:'a',name:'pointer',shape});
    assert.deepEqual(input,copy);
  }
  assert.deepEqual(proposalInfo({id:'b',name:'type',args:{text:'sensitive'}}),{id:'b',name:'type'});
});

test('split controls preserve the action space and typing policy',()=>{
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const common=toolsFor('bound'),split=toolsFor('bound',{splitPointer:true});
  assert.deepEqual(common.at(-1).name,'pointer');
  assert.deepEqual(common.slice(0,-1),split.slice(0,common.length-1));
  assert.deepEqual(split.slice(common.length-1).map(x=>x.name),['click','double_click','right_click','move','drag_to']);
  for(const {name} of split.slice(common.length-1)){
    const args={point:'307,205'};
    assert.deepEqual(command('pointer',{kind:name,...args}),command(name,args));
  }
  assert.deepEqual(toolsFor('bound',{slotGuidance:true}),common);
});

test('a named target changes only the coordinate field and cannot bypass Pi or reuse a stale frame',async()=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const {toolsFor}=require('../benchmarks/verified.cjs');
  for(const splitPointer of [true,false]){
    const name=splitPointer?'click':'pointer';
    for(const mode of ['valid','stale','miss','cancel','invalid','extra']){
      let calls=0;
      const cancel=new AbortController(),inputs=[],results=[];
      const locate=async({jpeg,target})=>{
        calls++;
        assert.deepEqual([jpeg,target],['image','label']);
        if(mode==='stale')throw Error('scene_changed');
        if(mode==='cancel')cancel.abort();
        return mode==='miss'?null:'250,500';
      };
      const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',{splitPointer,locate})}]});
      const tool=runtime.declarations.find(t=>t.name===name);
      assert.ok(tool.parameters.properties.target&&!tool.parameters.properties.point);
      let n=0;
      const actor={locate,reply:(id,r)=>results.push(r),
        snapshot:async()=>{
          if(n++)return null;
          const args={target:'label'};
          if(!splitPointer)args.kind=mode==='invalid'?'unknown':'click';
          if(mode==='invalid'&&splitPointer)delete args.target;
          if(mode==='extra')args.point='999,999';
          return {id:'p',name,args};
        }};
      const task=decide({actor,runtime,signal:cancel.signal,note(){},observation:{jpeg:'image',step:0},
        step:async input=>{inputs.push(input);return {type:'observation',step:1,jpeg:'new'}}});
      if(mode==='cancel')await assert.rejects(task);
      else await task;
      assert.equal(calls,['invalid','extra'].includes(mode)?0:1);
      if(mode==='stale'){
        assert.equal(n,1);
        assert.deepEqual(results,[{posted:false,status:'scene_changed'}]);
      }
      assert.deepEqual(inputs,mode==='valid'?[{action:'CLICK',x:480,y:540}]:[]);
    }
  }
});

test('published keyboard contrast keeps the image fixed and verifies the requested selection independently',()=>{
  const {form}=require('./browser-options.cjs');
  const sha=v=>require('node:crypto').createHash('sha256').update(JSON.stringify(v)).digest('hex');
  const file=require.resolve('../benchmarks/browser-navigation-contrast.csv');
  const csv=require('node:fs').readFileSync(file,'utf8').trim();
  assert.ok(!csv.includes('"')); // simple, unquoted synthetic fields only
  const [head,...lines]=csv.split(/\r?\n/).map(line=>line.split(','));
  const layouts=new Map();
  for(const line of lines){
    assert.equal(line.length,head.length);
    const r=Object.fromEntries(head.map((k,i)=>[k,line[i]]));
    assert.match(r.fixture,/^keyboard(-alt)?$/);
    assert.match(r.mode,/^(nav|off)$/);
    assert.match(r.final_selection_sha256,/^[a-f0-9]{64}$/);
    const goal=sha(form(r.seed,r.fixture).targets);
    const exact=goal===r.final_selection_sha256;
    const actions=r.posts.split(' ').filter(Boolean);
    const keys=actions.every(a=>['PRESS','HOTKEY','TYPING','WAIT','DONE','FAIL'].includes(a));
    assert.equal(+r.exact,+exact);
    assert.equal(+r.keyboard_only,+keys);
    assert.equal(+r.success,Number(exact&&keys));
    assert.equal(+r.wrong_claim,Number(actions.at(-1)==='DONE'&&!(exact&&keys)));
    assert.equal(r.calls,r.applied);
    if(!layouts.has(r.seed))layouts.set(r.seed,[]);
    layouts.get(r.seed).push(r);
  }
  assert.equal(layouts.size,20);
  for(const group of layouts.values()){
    assert.equal(group.length,4);
    assert.equal(new Set(group.map(r=>r.initial_sha256)).size,1);
    assert.equal(new Set(group.map(r=>r.fixture+r.mode)).size,4);
    for(const mode of ['off','nav']){
      const [a,b]=group.filter(r=>r.mode===mode);
      assert.equal(a.same_selection,b.same_selection);
      assert.equal(+a.same_selection,Number(a.final_selection_sha256===b.final_selection_sha256));
    }
  }
});

function browserLedger(name){
  return readRows('browser-'+name);
}

function readRows(name){
  const file=require.resolve('../benchmarks/'+name+'.csv');
  const raw=require('node:fs').readFileSync(file,'utf8').trim();
  assert.ok(!raw.includes('"'));
  const [fields,...rows]=raw.split(/\r?\n/).map(line=>line.split(','));
  return rows.map(row=>{
    assert.equal(row.length,fields.length);
    return Object.fromEntries(fields.map((k,i)=>[k,row[i]]));
  });
}

function checkPointLedger(name,revision){
  const {createHash}=require('node:crypto');
  const {form}=require('./browser-options.cjs');
  const rows=browserLedger(name),plan=readRows('point-detail-plan');
  assert.equal(plan.length,48);
  assert.equal(rows.length,plan.length*3);
  for(const [i,p] of plan.entries()){
    const group=rows.slice(i*3,i*3+3);
    const {targets}=form(p.seed,p.fixture);
    const expected=createHash('sha256').update(JSON.stringify(targets.sort())).digest('hex');
    const matched=group.every(r=>r.initial_sha256===group[0].initial_sha256&&
      r.aim_sha256&&r.aim_sha256===group[0].aim_sha256);
    for(const [j,r] of group.entries()){
      assert.deepEqual([r.pair,r.seed,r.fixture,r.order,r.mode,r.revision],
        [p.pair,p.seed,p.fixture,String(j+1),[p.first,p.second,p.third][j],revision]);
      assert.equal(r.failed,'none');
      assert.match(r.initial_sha256,/^[0-9a-f]{64}$/);
      assert.match(r.final_selection_sha256,/^[0-9a-f]{64}$/);
      assert.equal(+r.matched,Number(matched));
      assert.equal(+r.exact,Number(r.final_selection_sha256===expected));
      const actions=r.posts.split(' ').filter(Boolean);
      assert.ok(actions.length<=6);
      assert.equal(+r.done,Number(actions.at(-1)==='DONE'));
      assert.equal(+r.wrong_done,Number(+r.done===1&&+r.exact===0));
      assert.equal(r.first_hit,r.presses.split(' ')[0]||'none');
      assert.equal(r.calls,r.applied);
      assert.equal(+r.offered,Number(Boolean(r.offer_ms)));
      assert.equal(+r.reviewed,Number(Boolean(r.review_ms)));
      if(r.mode==='direct')assert.equal(r.offered,'0');
      if(+r.offered){
        assert.ok(+r.review_bytes>0&&r.next_calls);
        if(+r.reviewed){
          if(revision==='5ab42c3')assert.equal(r.next_calls,'pointer');
          else{
            assert.match(r.next_calls,/^pointer( wait)?( finish)?$/);
            assert.equal(+r.passive_tails,r.next_calls.split(' ').length-1);
          }
          assert.equal(r.stop,'');
        }else if(!Number(r.fresh_point)){
          assert.ok(r.stop);
          assert.deepEqual(actions,[]);
          assert.equal(r.first_input_ms,'');
          assert.equal(r.presses,'');
        }
      }else assert.equal(r.next_calls,'');
    }
  }
  return rows;
}

test('frozen point reviews retain every scheduled attempt and independently verifiable selections',()=>{
  const prior=checkPointLedger('point-detail','5ab42c3');
  const next=checkPointLedger('point-recovery','252cb73');
  for(const [i,r] of next.entries()){
    assert.equal(r.initial_sha256,prior[i].initial_sha256);
    assert.ok(+r.fresh_point<=+r.fallback&&+r.fallback<=1&&!(+r.reviewed&&+r.fallback));
    if(r.mode==='direct')assert.equal(r.point_steps,'');
    assert.ok(+r.later_units>=0&&+r.later_calls>=0&&+r.later_calls<=+r.calls);
    if(!+r.later_units)assert.equal(+r.later_calls,0);
    if(+r.fresh_point)assert.equal(+r.reviewed,0);
    const steps=r.point_steps.split(' ').filter(Boolean);
    const count=name=>steps.filter(s=>s.startsWith(name+'.')).length;
    assert.equal(+r.blocked_repeat,count('blocked'));
    assert.equal(+r.unchanged,count('unchanged'));
    assert.equal(+r.fallback,count('fallback'));
    assert.equal(+r.fresh_point,count('proposed'));
    assert.equal(+r.relocated_change,count('changed'));
    assert.equal(+r.relocated,count('changed')+count('moved'));
    const actions=r.posts.split(' ');
    for(const step of steps){
      const [event,at]=step.split('.');
      if(['unchanged','moved','changed'].includes(event))assert.equal(actions[+at-1],'CLICK');
    }
  }
});

test('pointer cue pairs preserve the schedule, initial pixels, outcomes and action budget',()=>{
  const {createHash}=require('node:crypto');
  const rows=browserLedger('pointer');
  const plan=[];
  assert.equal(rows.length,80);
  for(const [i,r] of rows.entries()){
    const pair=rows[i^1];
    assert.equal(+r.index,i);
    assert.equal(+r.order,i%2);
    assert.equal(+r.group,Math.floor(i/4));
    assert.match(r.fixture,/^(checks|lists)$/);
    assert.match(r.mode,/^(plain|mark)$/);
    assert.notEqual(pair.mode,r.mode);
    for(const key of ['initial_sha256','seed','fixture','same_first_press','revision'])
      assert.equal(pair[key],r[key]);
    const presses=r.presses.split(' ').filter(Boolean);
    const posts=r.posts.split(' ').filter(Boolean);
    assert.ok(posts.length<=6);
    assert.equal(r.first_hit,presses[0]??'none');
    assert.ok(+r.distinct_presses<=presses.length);
    assert.equal(+r.wrong_done,Number(posts.at(-1)==='DONE'&&r.exact==='0'));
    assert.ok(+r.exact<=+r.ever_matched);
    assert.ok(+r.tool_applied<=+r.tool_call);
    const renders=r.render_ms.split(' ').filter(Boolean).length;
    assert.ok(renders<=posts.filter(a=>a.endsWith('CLICK')).length);
    plan.push({fixture:r.fixture,group:+r.group,mode:r.mode,order:+r.order,seed:r.seed});
  }
  assert.equal(new Set(plan.map(p=>p.seed)).size,40);
  assert.equal(createHash('sha256').update(JSON.stringify(plan)+'\n').digest('hex'),
    '1fd81bb75085de97bfaf806e62a9f1e46421c54b41dd5906849c14f0cd5d6850');
});

test('paired feedback trials separate an explicit finish, the final state and a receipt drain',()=>{
  const {form}=require('./browser-options.cjs');
  const rows=browserLedger('finish-feedback'),seeds=new Set();
  assert.equal(rows.length,40);
  for(const [i,r] of rows.entries()){
    assert.equal(r.track,'owl4b');
    assert.equal(r.mode,[0,3].includes(i%4)?'off':'explain');
    assert.equal(+r.pair,Math.floor(i/2));
    const other=rows[i^1];
    assert.equal(r.seed,other.seed);
    assert.equal(r.initial_sha256,other.initial_sha256);
    seeds.add(r.seed);
    const {targets}=form(r.seed,'loading');
    const digest=require('node:crypto').createHash('sha256').update(JSON.stringify(targets.sort())).digest('hex');
    assert.equal(+r.exact,Number(digest===r.final_selection_sha256));
    assert.ok(+r.exact<=+r.ever_matched);
    const posts=r.posts?r.posts.split(' '):[];
    const ids=r.post_units?r.post_units.split(' ').map(Number):[];
    const units=r.batches.split('|').map(u=>u==='-'?[]:u.split(' '));
    assert.equal(+r.applied,units.flat().length+Number(r.invalid));
    const active=units.slice(0,units.length-Number(r.drain));
    assert.equal(+r.no_candidate,active.filter(u=>!u.length).length);
    assert.equal(posts.length,ids.length);
    assert.ok(posts.length<=6&&ids.every((id,j)=>active[id]?.length&&(!j||id>ids[j-1])));
    assert.equal(+r.done,Number(posts.at(-1)==='DONE'));
    if(+r.done)assert.deepEqual(active[ids.at(-1)],['finish']);
    const mixed=active.flatMap((u,j)=>u.length>1&&u.includes('finish')?[j]:[]);
    assert.equal(+r.mixed,mixed.length);
    assert.equal(+r.explained,r.mode==='off'?0:mixed.length);
    assert.equal(+r.empty_three,mixed.filter(j=>j+3<active.length&&
      active.slice(j+1,j+4).every(u=>!u.length)).length);
  }
  assert.equal(seeds.size,20);
});

test('the desktop transfer audit retains both tracks and never treats missing evidence as unchanged',()=>{
  const rows=readRows('repoint-reach');
  assert.equal(rows.length,100);
  for(const [i,r] of rows.entries()){
    const id=String(i%50+1).padStart(3,'0');
    assert.equal(r.trial,(i<50?'solo-':'owl4b-')+id);
    assert.ok(['','0','1'].includes(r.first_change));
    assert.equal(+r.eligible,Number(r.first==='CLICK'&&r.first_change==='0'));
    if(r.first==='-'){
      assert.equal(r.no_input,'1');
      assert.equal(r.first_change,'');
    }
    assert.ok(+r.click_unchanged_anywhere<=+r.single_clicks);
    assert.ok(+r.click_unchanged_anywhere<=+r.unchanged_inputs);
    if(r.status!=='evaluated')assert.equal(r.strict,'0');
  }
});

test('browser repoint ledger preserves the pre-run pairing, scope, and receipt boundaries',()=>{
  const rows=browserLedger('repoint');
  const plan=rows.map(r=>({block:+r.block,fixture:r.fixture,mode:r.mode,order:+r.order,seed:r.seed}));
  const digest=require('node:crypto').createHash('sha256').update(JSON.stringify(plan)+'\n').digest('hex');
  assert.equal(digest,'7996f78229d9481c1a401b0dbcc0041c760c180789d335fb0eea68886da31511');
  assert.equal(rows.length,160);
  assert.equal(new Set(rows.map(r=>r.seed)).size,40);
  const modes=['assisted','direct','on-demand','reset'];
  for(let i=0;i<rows.length;i+=4){
    const block=rows.slice(i,i+4);
    assert.deepEqual(block.map(r=>r.mode).sort(),modes);
    for(const field of ['seed','fixture','initial_sha256','matched_direct_point'])
      assert.equal(new Set(block.map(r=>r[field])).size,1);
    for(const [j,r] of block.entries()){
      assert.equal(+r.index,i+j);
      assert.equal(+r.order,j);
      assert.equal(r.revision,'5ffeb35');
      assert.match(r.initial_sha256,/^[0-9a-f]{64}$/);
      const posts=r.posts?r.posts.split(' '):[];
      assert.ok(posts.length<=6);
      if(+r.unchanged)assert.equal(posts[0],'CLICK');
      const renew=+r.unchanged===1&&['reset','on-demand'].includes(r.mode);
      assert.equal(+r.renewed,Number(renew));
      assert.equal(+r.contexts,1+Number(renew));
      assert.equal(Boolean(r.renew_ms),renew);
      assert.equal(Boolean(r.closedCalls),renew);
      if(renew)assert.ok(+r.closedCalls>0&&+r.closedCalls<=+r.tool_call);
      assert.equal(r.closedApplied,r.closedCalls);
      assert.equal(r.tool_call,r.tool_applied);
      if(r.mode!=='assisted'&&!(r.mode==='on-demand'&&renew))assert.equal(+r.locates,0);
      assert.ok(+r.points<=+r.locates);
      assert.equal(+r.locates,r.locator_ms?r.locator_ms.split(' ').length:0);
      assert.equal(+r.done,Number(posts.at(-1)==='DONE'));
      assert.equal(+r.wrong_done,Number(+r.done===1&&+r.exact===0));
      assert.ok(+r.ever>=+r.exact);
      for(const key of ['first_input_ms','first_change_ms','renew_ms'])
        if(r[key])assert.ok(+r[key]>=0&&+r[key]<=+r.elapsed_ms);
    }
  }
});

test('delayed option trials conserve actions, receipts and the independently checked selections',()=>{
  const {form}=require('./browser-options.cjs');
  const solo=browserLedger('loading'),owl=browserLedger('loading-owl4b'),pairs=new Map();
  const words=value=>value?value.split(' '):[];
  assert.equal(solo.length,60);
  assert.equal(owl.length,20);
  for(const r of owl){
    assert.equal(r.track,'owl4b');
    assert.equal(r.mode,'observeWait');
    assert.equal(words(r.lookup_ms).length,+r.lookups);
    assert.ok(+r.points<=+r.lookups);
    assert.ok(words(r.hits).length<=+r.points);
  }
  for(const r of [...solo,...owl]){
    const {targets}=form(r.seed,'loading');
    const goal=require('node:crypto').createHash('sha256').update(JSON.stringify(targets.sort())).digest('hex');
    assert.equal(Number(r.exact),Number(goal===r.final_selection_sha256));
    const posts=words(r.posts),units=r.batches.split('|').map(u=>u==='-'?[]:words(u));
    const ids=words(r.post_units).map(Number);
    assert.equal(posts.length,ids.length);
    assert.equal(posts.length,words(r.post_ms).length);
    assert.equal(posts.length,new Set(ids).size);
    assert.ok(posts.length<=6);
    assert.equal(+r.done,Number(posts.at(-1)==='DONE'));
    assert.equal(+r.applied,units.flat().length+Number(r.invalid));
    const waits=ids.filter((id,i)=>posts[i]==='WAIT');
    assert.equal(waits.length,+r.waits);
    for(const id of waits)assert.equal(units[id][0],'wait');
    const conflicts=waits.filter(id=>units[id].some(name=>!['wait','finish','fail'].includes(name)));
    assert.equal(conflicts.length,+r.wait_conflicts);
    assert.equal(+r.hints,r.mode==='waitFeedback'?conflicts.length:0);
    const polls=words(r.samples).map(Number);
    assert.equal(polls.length,r.mode==='observeWait'?waits.length:0);
    assert.ok(polls.every(n=>n>=1&&n<=15));
    assert.ok(+r.settled<=polls.filter(n=>n>=2).length);
    assert.equal(polls.length,words(r.observed_ms).length);
    const first=posts.findIndex(name=>!['WAIT','DONE','FAIL'].includes(name));
    assert.equal(+r.input_before_change,Number(first>=0&&(!r.first_change_post||first<+r.first_change_post)));
    if(!pairs.has(r.seed))pairs.set(r.seed,[]);
    pairs.get(r.seed).push(r);
  }
  assert.equal(pairs.size,20);
  for(const group of pairs.values()){
    assert.deepEqual(group.map(v=>v.track||v.mode).sort(),['observeWait','off','owl4b','waitFeedback']);
    assert.equal(new Set(group.map(v=>v.initial_sha256)).size,1);
    assert.equal(new Set(group.map(v=>v.pair)).size,1);
  }
});

test('a fresh observation is not a post or a successful recovery',()=>{
  const {form}=require('./browser-options.cjs');
  const prior=browserLedger('loading-owl4b'),rows=browserLedger('refresh');
  assert.equal(rows.length,6);
  assert.equal(rows[0].seed,prior[13].seed);
  assert.equal(new Set(rows.map(r=>r.seed)).size,rows.length);
  for(const r of rows){
    assert.equal(r.sample,prior.some(p=>p.seed===r.seed)?'repeat':'new');
    const targets=form(r.seed,r.fixture).targets.sort();
    const goal=require('node:crypto').createHash('sha256').update(JSON.stringify(targets)).digest('hex');
    assert.equal(+r.exact,Number(goal===r.final_selection_sha256));
    assert.equal(r.initial_sha256,prior[13].initial_sha256);
    assert.equal(r.contexts,'1');
    assert.equal(r.applied,r.proposals);
    assert.ok(+r.reobserved<=1&&+r.reobserved<=+r.stale);
    assert.ok(r.posts.split(' ').length<=6);
  }
});

test('closing diagnostics preserve the independent score across readers and never post a late claim',()=>{
  const {form}=require('./browser-options.cjs');
  const baseline=browserLedger('navigation-contrast').filter(r=>r.mode==='nav');
  for(const arm of ['closing','readback','boundary']){
    const expected=baseline.filter((_,i)=>arm!=='readback'||i%2===0);
    const rows=browserLedger(arm);
    assert.equal(rows.length,expected.length);
    for(const [i,r] of rows.entries()){
      for(const key of ['fixture','seed','initial_sha256'])assert.equal(r[key],expected[i][key]);
      const {targets}=form(r.seed,r.fixture);
      const goal=require('node:crypto').createHash('sha256').update(JSON.stringify(targets)).digest('hex');
      const actions=r.posts.split(' ').filter(Boolean);
      const exact=goal===r.final_selection_sha256;
      assert.equal(+r.exact,+exact);
      assert.ok(actions.length<=6);
      const keys=actions.every(a=>['PRESS','HOTKEY','TYPING','WAIT','DONE','FAIL'].includes(a));
      assert.equal(+r.success,Number(exact&&keys));
      assert.equal(+r.done,Number(actions.at(-1)==='DONE'));
      if(arm!=='boundary')continue;
      const eligible=actions.length===6&&!['DONE','FAIL'].includes(actions.at(-1));
      assert.equal(r.claim==='skipped',!eligible);
      assert.equal(r.boundary_names.split(' ').filter(Boolean).length,Number(r.proposals));
      if(['finish','fail'].includes(r.claim)){
        assert.equal(r.boundary_names,r.claim);
        assert.equal(r.units,'1');
        assert.equal(r.proposals,'1');
        assert.equal(r.drain_units,'1');
        assert.equal(r.stable,'1');
        assert.equal(r.done,'0');
      }
    }
  }
});

test('isolated visual forms have identical pixels for a layout and require the exact requested set',()=>{
  const {form,judge}=require('./browser-options.cjs');
  const first=form('90b294be726805cd'),other=form('13c80b06ba8b9212');
  assert.notEqual(first.content,other.content);
  assert.deepEqual(first,form('90b294be726805cd'));
  const lists=form('90b294be726805cd','lists');
  const keyboard=form('90b294be726805cd','keyboard');
  const otherRequest=form('90b294be726805cd','keyboard-alt');
  assert.equal(otherRequest.content,keyboard.content);
  assert.equal(new Set(keyboard.targets.concat(otherRequest.targets)).size,4);
  assert.notEqual(otherRequest.instruction,keyboard.instruction);
  assert.equal(keyboard.content,lists.content);
  assert.deepEqual(keyboard.targets,lists.targets);
  assert.notEqual(keyboard.instruction,lists.instruction);
  const choices=[...lists.content.matchAll(/<option>(\w+)<\/option>/g)].map(item=>item[1]);
  assert.equal(new Set(choices).size,8);
  assert.ok(choices.slice(1,4).includes(lists.targets[0]));
  assert.ok(choices.slice(5).includes(lists.targets[1]));
  assert.equal(judge(lists.targets,[choices[0],lists.targets[1]],[]).exact,false);
  assert.equal(judge(lists.targets,lists.targets,[]).exact,true);
  assert.throws(()=>form('90b294be726805cd','unknown'));
  const pref=form('90b294be726805cd','preferences');
  assert.equal((pref.content.match(/type="radio"/g)||[]).length,8);
  assert.equal((pref.content.match(/checked/g)||[]).length,0);
  assert.notEqual(pref.content,form('13c80b06ba8b9212','preferences').content);
  assert.equal(judge(pref.targets,pref.targets.slice(1),[]).exact,false);
  assert.equal(judge(pref.targets,[...pref.targets].reverse(),[]).exact,true);
  assert.ok(pref.targets.every(v=>pref.content.includes('value="'+v+'"')&&pref.instruction.includes(v)));
  const [a,b]=first.targets;
  assert.equal(judge([a,b],[a,b],[]).exact,true);
  assert.equal(judge([a,b],[b],[b]).exact,false);
  const report=judge([a,b],[b],[b],[null,'different',b],['CLICK','DONE']);
  assert.deepEqual(report.pointer,['outside','other','requested']);
  assert.equal(report.first_change_correct,true);
  assert.equal(report.unverified_done,true);
  assert.ok(!JSON.stringify(report).includes(b));
  assert.equal(judge([a,b],[],[],[],['WAIT']).unverified_done,false);
  assert.equal(judge([a,b],[a,b,'extra'],['extra']).exact,false);
  assert.equal(judge([a,b],[a,b],['extra']).first_change_correct,false);
});

test('batch boundaries do not change the screenshot actor or accept command fragments',()=>{
  const {assignment,profileFor}=require('../benchmarks/verified.cjs');
  const uid=require('../benchmarks/pilot50.json').os[0];
  assert.ok(assignment('os/'+uid,false));
  assert.ok(assignment('os/'+uid,true));
  for(const key of ['../../os/'+uid,'os/'+uid+';env','os/--full','os/'+uid+' extra','os/'+uid+'\n']){
    assert.equal(assignment(key,true),false);
    assert.equal(assignment(key,false),false);
  }
  const p=profileFor('4');
  assert.equal(p.screenshotSlices,4);
  assert.match(p.actorHash,/^[a-f0-9]{64}$/);
  assert.deepEqual(p,profileFor('4'));
  assert.throws(()=>profileFor('2'));
});

test('profile freezes view checks, grounding authority and argument surface separately',()=>{
  const {fingerprint}=require('../benchmarks/verified.cjs');
  const profiles=[fingerprint('bound'),fingerprint('bound','solo',true),fingerprint('bound','owl4b',true)];
  assert.equal(new Set(profiles).size,3);
  const script=require.resolve('../benchmarks/verified.cjs');
  const run=(track,policy='bound',layout='grouped',followup='0',reobserve='0',finish='0')=>require('node:child_process').spawnSync(
    process.execPath,[script,'--profile','4'],{encoding:'utf8',
      env:{...process.env,FD_OSWORLD_TRACK:track,FD_OSWORLD_POLICY:policy,FD_OSWORLD_CHECK_POINTER:'0',
        FD_OSWORLD_CHECK_FINISH:finish,FD_OSWORLD_INTERFACE:layout,FD_OSWORLD_FOLLOWUP:followup,FD_OSWORLD_REOBSERVE:reobserve}});
  const sealed=JSON.parse(run('solo','bound','discrete','0','0','1').stdout);
  assert.equal(sealed.checkFinish,true);
  assert.notEqual(sealed.actorHash,fingerprint('bound','solo',true,'discrete'));
  assert.notEqual(run('solo','bound','grouped','0','0','1').status,0);
  assert.notEqual(run('solo','bound','discrete','0','0','maybe').status,0);
  const renewal=JSON.parse(run('owl4b','bound','grouped','0','1').stdout);
  assert.equal(renewal.reobserve,true);
  const readOnly=JSON.parse(run('owl4b','bound','grouped','0','readonly').stdout);
  assert.equal(readOnly.reobserve,true);
  assert.equal(readOnly.readOnly,true);
  assert.notEqual(readOnly.actorHash,renewal.actorHash);
  assert.notEqual(run('solo','bound','grouped','0','readonly').status,0);
  assert.notEqual(run('owl4b','bound','grouped','1','readonly').status,0);
  assert.notEqual(renewal.actorHash,profiles[2]);
  assert.notEqual(run('solo','bound','grouped','0','1').status,0);
  assert.notEqual(run('owl4b','bound','grouped','1','1').status,0);
  assert.notEqual(run('owl4b','bound','grouped','0','maybe').status,0);
  assert.notEqual(run('solo','bound','grouped','1').status,0);
  assert.notEqual(run('owl4b','bound','grouped','anything').status,0);
  const extra=JSON.parse(run('owl4b','bound','grouped','1').stdout);
  assert.equal(extra.followup,true);
  assert.notEqual(extra.actorHash,profiles[2]);
  const restart=JSON.parse(run('owl4b','bound','grouped','cold').stdout);
  assert.equal(restart.followup,'cold');
  assert.notEqual(extra.actorHash,restart.actorHash);
  assert.notEqual(run('solo','bound','grouped','cold').status,0);
  assert.equal(JSON.parse(run('solo').stdout).checkPointer,false);
  assert.equal(JSON.parse(run('owl4b').stdout).actorHash,profiles[2]);
  assert.notEqual(run('unknown').status,0);
  assert.notEqual(run('owl4b','baseline').status,0);
  for(const track of ['solo','owl4b']){
    const candidate=JSON.parse(run(track,'bound','discrete').stdout);
    assert.equal(candidate.layout,'discrete');
    assert.equal(candidate.checkPointer,true);
    assert.equal(candidate.actorHash,fingerprint('bound',track,true,'discrete'));
    assert.ok(!profiles.includes(candidate.actorHash));
  }
  assert.notEqual(run('solo','baseline','discrete').status,0);
  assert.notEqual(run('solo','bound','automatic').status,0);
});

test('discrete projections preserve the field gate and separate pointer authority',()=>{
  const {toolsFor,interfaceFor}=require('../benchmarks/verified.cjs');
  for(const assisted of [false,true]){
    const actor=interfaceFor('discrete',assisted?async()=>null:false);
    assert.equal(actor.slotGuidance,true);
    const tools=toolsFor('bound',actor);
    assert.deepEqual(tools,toolsFor('bound',interfaceFor('discrete',assisted)));
    assert.equal(tools.some(t=>t.name==='pointer'),false);
    assert.deepEqual(tools.find(t=>t.name==='click').parameters.required,[assisted?'target':'point']);
    assert.deepEqual(tools.find(t=>t.name==='type').parameters.required,['field','purpose','text']);
  }
});

test('direct and named points never commit after a negative view check',async()=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  let observed;
  const replies=[];
  const actor={snapshot:async()=>({name:'pointer',id:'p',args:{kind:'double_click',point:'450,100'}}),
    checkPointer:async jpeg=>{observed=jpeg;return false},
    reply:(id,facts)=>replies.push(facts)};
  const next=await decide({actor,runtime,signal:new AbortController().signal,
    observation:{step:0,jpeg:'original'},step:assert.fail,note(){}});
  assert.equal(observed,'original');
  assert.equal(next,null);
  assert.deepEqual(replies,[{posted:false,status:'scene_changed'}]);
});

test('only positive evidence permits DONE and no finish verdict grants recovery',async()=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  for(const verdict of [true,false,'true',null,undefined,'disconnect','cancel','fail','disabled']){
    const replies=[],posts=[],cancel=new AbortController();
    let checks=0,requests=0;
    const actor={snapshot:async()=>({name:verdict==='fail'?'fail':'finish',id:'f'+(++requests),args:{}}),
      reply:(id,r)=>replies.push(r),checkPointer:assert.fail,recovery:{claim:assert.fail,fence(){}},
      checkFinish:verdict==='disabled'?undefined:async jpeg=>{
        checks++;
        assert.equal(jpeg,'latest');
        if(verdict==='disconnect')throw Error('lost connection');
        if(verdict==='cancel'){cancel.abort();return true}
        return verdict;
      }};
    const run=()=>decide({actor,runtime,signal:cancel.signal,bound:true,note(){},
      observation:{step:3,jpeg:'latest'},step(input){posts.push(input.action);return {type:'ended'}}});
    if(verdict==='disconnect'||verdict==='cancel')await assert.rejects(run,/lost connection|abort/i);
    else await run();
    assert.equal(requests,1);
    assert.equal(checks,Number(!['disabled','fail'].includes(verdict)));
    assert.deepEqual(posts,verdict==='fail'?['FAIL']:[true,'disabled'].includes(verdict)?['DONE']:[]);
    if(!posts.length)assert.ok(replies.every(r=>r.posted===false));
  }
});

test('Screenshot inputs use native display extents and the restricted keyboard',()=>{
  assert.deepEqual(command('click',{point:'[1000, 1000]'}),{action:'CLICK',x:1919,y:1079});
  assert.deepEqual(command('move',{point:'500,500'}),{action:'MOVE_TO',x:960,y:540});
  assert.deepEqual(command('key',{key:'Ctrl+s'}),{action:'HOTKEY',keys:['ctrl','s']});
  assert.deepEqual(command('scroll',{dy:'-2'}),{action:'SCROLL',dy:-2});
  for(const [name,args] of [['type',{text:'a\n'}],['key',{key:'alt+f2'}],
    ['key',{key:'ctrl+alt+t'}],['exec',{}],['scroll',{dy:'0'}],['move',{point:'1001,0'}]])
    assert.throws(()=>command(name,args));
});

test('Linux edit ledgers bind paired views, call and input budgets, and final field hashes',()=>{
  const {material}=require('./browser-edits.cjs');
  const hash=v=>require('node:crypto').createHash('sha256').update(v).digest('hex');
  const words=s=>s?s.split(' '):[];
  const seen=new Set();
  for(const [name,arm] of [['edits','keys'],['edit-burst','burst']]){
    const rows=browserLedger(name);
    assert.equal(rows.length,40);
    for(const [i,row] of rows.entries()){
      const pair=Math.floor(i/2);
      assert.equal(+row.pair,pair);
      assert.equal(row.mode,['base',arm][(i+pair+Math.floor(pair/4))%2]);
      assert.equal(row.task,['undo','redo','select','clear'][pair%4]);
      assert.match(row.initial,/^[a-f0-9]{64}$/);
      if(i%2){
        assert.equal(row.seed,rows[i-1].seed);
        assert.equal(row.initial,rows[i-1].initial);
      }else{
        assert.ok(!seen.has(row.seed));
        seen.add(row.seed);
      }
      const {expected}=material(row.seed,row.task);
      const ok=hash(expected)===row.final&&(row.task!=='select'||+row.selection===expected.length);
      assert.match(row.final,/^[a-f0-9]{64}$/);
      assert.equal(+row.exact,Number(ok));
      assert.ok(+row.ever>=+row.exact&&+row.ever<=1);
      const posts=words(row.posts),ids=words(row.post_units).map(Number);
      const batches=row.batches.split('|').map(unit=>unit==='-'?[]:words(unit));
      const calls=batches.flat();
      assert.equal(posts.length,ids.length);
      assert.ok(posts.length<=6);
      assert.equal(+row.done,Number(posts.at(-1)==='DONE'));
      assert.equal(+row.key_posts,posts.filter(x=>x==='PRESS'||x==='HOTKEY').length);
      assert.equal(+row.applied,calls.length+Number(row.invalid));
      const unpostedFinishes=calls.filter(x=>x==='finish').length-Number(row.done);
      assert.equal(calls.length,posts.length+unpostedFinishes+Number(row.limit_refusals)+Number(row.refused));
      assert.ok(+row.refused>=Number(row.expired)+Number(row.scene_changed));
      assert.ok(Number.isInteger(+row.retired)&&+row.retired>=0);
      assert.equal(words(row.key_shapes).length,calls.filter(x=>x==='key').length);
      assert.equal(+row.multi_key,batches.filter(b=>b[0]==='key'&&b[1]==='key').length);
      for(const [j,id] of ids.entries()){
        assert.ok(batches[id]?.length&&(!j||id>=ids[j-1]));
        if(id===ids[j-1]){
          assert.equal(row.mode,'burst');
          assert.deepEqual(batches[id],['key','key']);
          assert.notEqual(id,ids[j-2]);
          assert.ok(posts.slice(j-1,j+1).every(p=>p==='PRESS'||p==='HOTKEY'));
        }
      }
      assert.ok(+row.elapsed_ms>=+row.first_ms&&+row.first_ms>=0);
    }
  }
});

test('editing continuations require distinct proposals, a settled history and a local key scope',()=>{
  const {EditBatch}=require('./edit-batch.cjs');
  const key=(id,key)=>({id,name:'key',args:{key}});
  const first=key('a','shift+left'),second=key('b','right');
  for(const bad of [null,key('a','end'),key('b','a'),key('b','control+v'),key('b','alt+left'),
    key('b','ctrl+s'),key('b','tab'),key('b','enter'),key('b','escape'),key('b','ctrl+backspace+delete'),
    {id:'b',name:'pointer',args:{}},{...second,args:{key:'up',extra:'x'}}]){
    const trial=new EditBatch();
    trial.begin(new Map());
    assert.equal(trial.hold(first,bad),false);
    assert.equal(trial.ready(),false);
    assert.equal(trial.take(),undefined);
  }
  const trial=new EditBatch();
  trial.begin(new Map([['old','pending']]));
  assert.equal(trial.hold(first,second),true);
  assert.equal(trial.ready(),false);
  assert.deepEqual(trial.clear(),['b']);
  assert.equal(trial.held,false);
});

test('only the disposable editing probe can retain a second key while the lease is live',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {EditBatch}=require('./edit-batch.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const mode of ['base','ok','revoke','expired','no-effect','stop','extra','finish','forbidden']){
    const streams=[],posts=[],cancel=new AbortController(),navigation=mode==='base'?undefined:new EditBatch();
    const action=key=>['key',{key}];
    const batch=[action('shift+right'),action(mode==='forbidden'?'ctrl+s':'backspace')];
    if(mode==='extra')batch.push(action('home'));
    if(mode==='finish')batch.push(['finish']);
    const {transport,isActive}=serialTransport(streams,[batch]);
    const actor=reviewedSession('edit',()=>{},cancel,transport,4,{navigation,
      matchView:async jpeg=>navigation.held&&mode!=='revoke'&&jpeg==='/9j/AQ=='});
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
    await actor.connect();
    let observation={step:0,jpeg:'/9j/AA=='};
    const once=()=>decide({actor,runtime,signal:cancel.signal,bound:true,observation,note(){},
      step(input){
        posts.push(input.keys??input.key);
        return {type:'observation',step:posts.length,jpeg:mode==='no-effect'?observation.jpeg:'/9j/AQ=='};
      }});
    observation=await once();
    if(mode==='expired')navigation.deadline=0;
    if(mode==='stop'){
      cancel.abort();
      await assert.rejects(once(),/abort/i);
    }else{
      const view=await once();
      await actor.finish((view??observation).jpeg);
      const receipts=streams[0].filter(m=>m.item?.type==='function_call_output').map(m=>JSON.parse(m.item.output));
      assert.equal(receipts.length,batch.length);
      assert.equal(receipts.filter(r=>r.posted).length,posts.length);
    }
    assert.equal(isActive(),false);
    assert.deepEqual(posts,mode==='ok'?[['shift','right'],'backspace']:[['shift','right']],mode);
    assert.equal(navigation?.tail.length??0,0);
  }
});

test('key diagnostics distinguish parsed names from allowed operations without disclosing operands',()=>{
  const {proposalInfo,toolsFor}=require('../benchmarks/verified.cjs');
  for(const [key,shape] of [
    ['ctrl+shift+z','standard_name'],['Control+Return','normalized_name'],
    ['control+shift','modifier_only'],['meta+z','invalid_modifier'],['a+b','invalid_modifier'],
    ['private','unsupported_name'],['Ctrl+Alt+T','restricted_chord'],['alt+F2','restricted_chord'],
    ['Alt+Ctrl+Del','restricted_chord'],['ctrl++a','invalid_syntax'],[null,'invalid_syntax']
  ]){
    assert.deepEqual(proposalInfo({id:'k',name:'key',args:{key}}),{id:'k',name:'key',shape});
    if(shape==='standard_name'||shape==='normalized_name')assert.equal(command('key',{key}).action,'HOTKEY');
    else assert.throws(()=>command('key',{key}));
  }
  const plain=toolsFor('bound'),described=toolsFor('bound',{describeKeys:true});
  assert.notDeepEqual(plain,described);
  const argument=list=>list.find(t=>t.name==='key').parameters.properties.key;
  argument(described).description=argument(plain).description;
  assert.deepEqual(plain,described);
});

test('Linux key aliases preserve physical chords, permission checks and private diagnostics',()=>{
  const {proposalInfo}=require('../benchmarks/verified.cjs');
  for(const [alias,canonical] of [['Control+S','ctrl+s'],['Shift+ArrowRight','shift+right'],
    ['Escape','esc'],['CTRL+Return','ctrl+enter'],['PgDn','pagedown'],['Spacebar','space']]){
    assert.deepEqual(command('key',{key:alias}),command('key',{key:canonical}));
    assert.deepEqual(proposalInfo({id:'k',name:'key',args:{key:alias}}),
      {id:'k',name:'key',shape:'normalized_name'});
  }
  for(const key of ['Control+Alt+T','Alt+F2','Alt+Control+Del','Control+Control+a','Ctrl +','Control + S',
      'Ctrl++c','Meta+a','Ctrl-S','Ctrl S','Enter;test','control+\nS',' K','  ','Ctrl+1+2',null])
    assert.throws(()=>command('key',{key}));
  assert.deepEqual(command('type',{text:'Control + S'}),{action:'TYPING',text:'Control + S'});
  assert.equal(JSON.stringify(proposalInfo({id:'k',name:'key',args:{key:'private data'}})).includes('private'),false);
});

test('one screenshot gets one candidate, no speech actions, and a sealed receipt unit',async()=>{
  const sock=new EventEmitter(),wire=[];
  Object.assign(sock,{readyState:1,bufferedAmount:0,terminate(){},
    send:raw=>wire.push(JSON.parse(raw)),close:()=>sock.emit('close')});
  const event=(type,data={})=>sock.emit('message',JSON.stringify({type,...data}),false);
  const call=id=>event('response.function_call_arguments.done',{name:'wait',call_id:id,arguments:'{}'});
  const frame=index=>{
    event('sglang.input_image.accepted');
    for(let i=index*50;i<index*50+50;i++)event('sglang.input_audio.accepted',{seq:i,accepted_end_ms:20*(i+1)});
    event('sglang.unit.done',{unit_id:'unit_'+index,sglang:{media_time:{t_start_ms:index*1000,duration_ms:1000}}});
  };
  const notes=[];
  const client=session('Observe.',ev=>notes.push(ev),new AbortController(),()=>sock);
  const connection=client.connect();
  event('session.created',{session:{model}});
  const cfg=wire[0].session;
  assert.equal(cfg.sglang.stack_frames,1);
  const granted={input_image_format:{max_bytes:524288,types:['image/jpeg'],max_frames_per_unit:1,max_stack_frames:1},
    native_full_duplex:true,native_unit_ms:1000,tool_result_receipts:true,supports_text_injection:true,
    sampling_parameters:['force_listen_count']};
  event('session.updated',{session:{...cfg,model,sglang:{...cfg.sglang,granted},
    audio:{input:{format:{rate:16000}},output:{format:{rate:24000}}}}});
  await connection;
  const prediction=client.snapshot('/9j/AA==');
  event('response.output_audio_transcript.delta',{delta:'wait()'});
  call('a');
  call('b');
  const results=()=>wire.filter(e=>e.item?.type==='function_call_output').map(e=>e.item.call_id);
  assert.deepEqual(results(),[]);
  frame(0);
  assert.deepEqual(await prediction,{id:'a',name:'wait',args:{}});
  assert.deepEqual(results(),[]);
  assert.equal(client.reply('b',{posted:true}),false);
  assert.equal(client.reply('a',{posted:true}),true);
  assert.deepEqual(results(),['a','b']);
  assert.equal(client.reply('a',{posted:true}),false);
  const finished=client.finish('/9j/AA==');
  for(const id of ['a','b']){
    const item={type:'function_call_output',call_id:id,status:'completed'};
    event('conversation.item.added',{item});
    event('conversation.item.done',{item,sglang:{unit_id:'unit_1'}});
  }
  call('c');
  frame(1);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(wire.at(-1).type,'sglang.input_audio.end');
  event('sglang.input_audio.drained',{consumed_ms:2000,accepted_end_ms:2000});
  event('session.closed');
  assert.equal((await finished).errors,0);
  assert.equal(wire.filter(e=>e.item?.role==='user').length,1);
  assert.equal(wire.filter(e=>e.item?.type==='function_call_output').length,2);
  assert.equal(notes.filter(s=>s==='tool.retired').length,1);
  assert.equal(new Set(wire.map(e=>e.event_id)).size,wire.length);
});

function lockStep(){
  const {Realtime}=require('../FlagDive/solo/realtime.cjs');
  const trace=[],actions=[];
  const actor=new Realtime({scope:'verified',taskPrompt:'Inspect.',tools:declarations,
    hz:1,quiet:true,omni:true,transport(){},emit(type){if(type==='unit.done')trace.push(type)},
    onCall(id){actions.push(id)},onClose(){}});
  Object.assign(actor,{state:'ready',maxBytes:524288,receipts:true,arm(){},
    post(e){if(e.item?.call_id)trace.push(e.item.call_id)}});
  const frame=()=>actor.screenshot('/9j/AA==');
  const propose=(id,name='wait',args='{}')=>actor.event({
    type:'response.function_call_arguments.done',call_id:id,name,arguments:args});
  const done=()=>actor.event({type:'sglang.unit.done',unit_id:'unit_'+actor.units,
    sglang:{media_time:{t_start_ms:actor.units*1000,duration_ms:1000}}});
  return {actor,frame,propose,done,trace,actions};
}

test('a malformed argument and a conflicting finish wait for the unit boundary',()=>{
  const {actor,frame,propose,done,trace,actions}=lockStep();
  frame();
  propose('bad','wait','{');
  propose('stop','finish');
  propose('other');
  assert.deepEqual(trace,[]);
  assert.throws(()=>actor.event({type:'conversation.item.added',
    item:{type:'function_call_output',call_id:'bad'}}),/unexpected result/);
  done();
  assert.deepEqual(actions,[]);
  assert.deepEqual(trace,['unit.done','bad','stop','other']);
  assert.ok([...actor.calls.values()].every(v=>v==='sent'));
});

test('no speculative receipt, EOS or additional frame for an unknown action outcome',()=>{
  const {actor,frame,propose,done,trace,actions}=lockStep();
  assert.throws(()=>propose('early'),/outside screenshot/);
  frame();
  propose('first');
  propose('bad','wait','{');
  done();
  assert.throws(()=>propose('late'),/outside screenshot/);
  assert.throws(frame,/pending screenshot/);
  assert.throws(()=>actor.end(),/pending screenshot/);
  actor.close('cancelled');
  assert.equal(actor.respond('first',{posted:true}),false);
  assert.deepEqual(actions,['first']);
  assert.deepEqual(trace,['unit.done']);
});

test('synchronous refusal with a fresh screenshot still sends outcomes first',()=>{
  const {actor,frame,propose,done,trace}=lockStep();
  actor.emit=type=>{if(type==='unit.done'){trace.push(type);frame();trace.push('next')}};
  frame();
  propose('dry');
  assert.ok(actor.respond('dry',{posted:false}));
  assert.deepEqual(trace,[]);
  done();
  assert.deepEqual(trace,['unit.done','dry','next']);
});

test('every supported group length preserves admission order under reversed verdicts',()=>{
  for(let size=1;size<=32;size++){
    const {actor,frame,propose,done,trace}=lockStep();
    frame();
    const ids=Array.from({length:size},(_,i)=>String(i));
    for(const id of ids)propose(id);
    for(const id of ids.slice(1).reverse()){
      assert.equal(actor.respond(id,{posted:false,status:'one_action_per_step'}),true);
    }
    assert.deepEqual(trace,[]);
    done();
    assert.deepEqual(trace,['unit.done']);
    assert.equal(actor.respond('0',{posted:false,status:'dry_run'}),true);
    assert.deepEqual(trace,['unit.done',...ids]);
    assert.ok(ids.every(id=>actor.calls.get(id)==='sent'));
  }
});

test('Pi does not replay uncertain inputs or send a dummy FAIL when idle',async()=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>declarations}]});
  const inputs=[],replies=[];
  const queue=[null,{id:'1',name:'click',args:{point:'invalid'}},{id:'2',name:'wait',args:{}}];
  const options={runtime,observation:{jpeg:'jpeg',step:0},signal:new AbortController().signal,note(){},
    actor:{snapshot:()=>queue.shift(),reply:(id,r)=>replies.push([id,r.posted])},
    step:input=>{inputs.push(input);throw Error('uncertain')}};
  await assert.rejects(decide(options),/uncertain/);
  assert.deepEqual(replies,[['1',false]]);
  assert.equal(await decide(options),null);
  assert.deepEqual(inputs,[{action:'WAIT'}]);
});

test('no-effect budget survives waits and expires on a visible transition',async()=>{
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const {InputGuard}=require('../FlagDive/plugins/computer/live-input.cjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>declarations}]});
  const actions=[],replies=[],guard=new InputGuard();
  const counter={value:0};
  let name='click',jpeg='same';
  const actor={
    snapshot:()=>({id:String(counter.value++),name,args:name==='click'?{point:'10,15'}:{}}),
    reply:(_,r)=>replies.push(r.status)};
  let observation={step:0,jpeg};
  const run=()=>decide({actor,runtime,observation,signal:new AbortController().signal,note(){},guard,step:input=>{
    actions.push(input.action);
    return {step:observation.step+1,type:'observation',jpeg};
  }});
  observation=await run();
  name='wait';
  observation=await run();
  name='click';
  observation=await run();
  assert.equal(await run(),null);
  assert.deepEqual(actions,['CLICK','WAIT','CLICK']);
  assert.deepEqual(replies.slice(-3),Array(3).fill('repeated_without_change'));
  name='wait';jpeg='new';
  observation=await run();
  assert.equal(replies.at(-1),'screen_changed');
  name='click';
  assert.equal((await run()).step,5);
  assert.equal(replies.at(-1),'screen_unchanged');
});

test('slot wording and higher slicing are isolated and require an explicit grant',()=>{
  const {Realtime}=require('../FlagDive/solo/realtime.cjs');
  const options={scope:'verified',taskPrompt:'A user objective.',quiet:true,omni:true,hz:1,
    screenshotPolicy:'slots',screenshotSlices:4,transport(){},tools:declarations,emit(){},onClose(){}};
  assert.throws(()=>new Realtime({...options,screenshotSlices:3}),/invalid screenshot slices/);
  assert.throws(()=>new Realtime({...options,scope:'live-input',hz:10}),/invalid screenshot policy/);
  let cfg;
  const s=new Realtime(options);
  s.ws={readyState:1,bufferedAmount:0,send:line=>{cfg=JSON.parse(line).session},terminate(){}};
  s.state='connecting';
  s.event({type:'session.created',session:{model}});
  assert.match(cfg.instructions,/no_action/);
  assert.ok(!cfg.instructions.includes('A user objective.'));
  assert.equal(cfg.sglang.max_slice_nums,4);
  const granted={input_image_format:{max_bytes:524288,types:['image/jpeg'],max_frames_per_unit:1,max_stack_frames:1,max_slice_nums:9},
    native_full_duplex:true,native_unit_ms:1000,tool_result_receipts:true,supports_text_injection:true,
    sampling_parameters:['force_listen_count']};
  assert.throws(()=>s.event({type:'session.updated',session:{...cfg,model,sglang:{...cfg.sglang,max_slice_nums:1,granted},
    audio:{input:{format:{rate:16000}},output:{format:{rate:24000}}}}}),/unconfirmed screenshot slices/);
});

test('a changed screen and near-duplicate clicks do not unlock identical writes',()=>{
  const {WriteFence}=require('../benchmarks/verified.cjs');
  const fence=new WriteFence();
  const click={action:'CLICK',x:410,y:610};
  const input={action:'TYPING',text:'A sample value'};
  fence.record(click,true);
  fence.check(input);
  fence.record(input,true);
  fence.record({action:'WAIT'},true);
  fence.record({...click,y:616},true);
  assert.throws(()=>fence.check(input),/duplicate_input_check_focus/);
  fence.record({...click,y:900},false);
  assert.throws(()=>fence.check(input),/duplicate_input_check_focus/);
  fence.record({...click,y:900},true);
  fence.check(input);
  fence.record(input,false);
  fence.record({action:'PRESS',key:'tab'},false);
  assert.throws(()=>fence.check(input),/duplicate_input_check_focus/);
  fence.record({action:'PRESS',key:'tab'},true);
  fence.check(input);
  new WriteFence().check(input);
});

test('duplicate writes trigger replanning with no payload in the receipt',async()=>{
  const {WriteFence}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>declarations}]});
  const input={action:'TYPING',text:'test value'};
  const writes=new WriteFence(),replies=[];
  writes.record(input,true);
  let calls=0;
  const actor={snapshot:()=>({id:String(++calls),name:'type',args:{text:input.text}}),reply:(_,r)=>replies.push(r)};
  const next=await decide({actor,runtime,observation:{step:4,jpeg:'abc'},signal:new AbortController().signal,
    note(){},writes,step:()=>assert.fail('duplicate posted')});
  assert.equal(next,null);
  assert.deepEqual(replies,Array(3).fill({posted:false,status:'duplicate_input_check_focus'}));
});

test('the compact screenshot tool surface retains every mouse primitive without an implicit click',()=>{
  const {toolsFor}=require('../benchmarks/verified.cjs');
  assert.equal(toolsFor('baseline'),declarations);
  assert.equal(toolsFor('slots'),declarations);
  assert.deepEqual(toolsFor('focus').map(t=>t.name),['key','type','scroll','wait','finish','fail','pointer']);
  for(const kind of ['click','double_click','right_click','move','drag_to']){
    const point='400,610';
    assert.deepEqual(command('pointer',{kind,point}),command(kind,{point}));
  }
  for(const kind of [undefined,'','constructor','toString','key','type','finish','wait','press']){
    assert.throws(()=>command('pointer',{kind,point:'123,20'}),/pointer kind/);
  }
  assert.throws(()=>command('pointer',{kind:'click',point:'1001,3'}),/point/);
});

test('Pi refuses ambiguous pointer requests, then passes the validated primitive to the operator',async()=>{
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('focus')}]});
  const inputs=[],replies=[],queue=[
    {id:'bad',name:'pointer',args:{point:'50,30'}},
    {id:'legacy',name:'click',args:{point:'50,30'}},
    {id:'ok',name:'pointer',args:{point:'500,500',kind:'move'}}
  ];
  const actor={snapshot:()=>queue.shift(),reply:(id,r)=>replies.push([id,r])};
  const next=await decide({actor,runtime,signal:new AbortController().signal,observation:{jpeg:'before',step:0},
    note(){},step:input=>{inputs.push(input);return {type:'observation',step:1,jpeg:'after'}}});
  assert.equal(next.step,1);
  assert.deepEqual(inputs,[{action:'MOVE_TO',x:960,y:540}]);
  assert.deepEqual(replies.map(([id,r])=>[id,r.posted,r.action]),
    [['bad',false,undefined],['legacy',false,undefined],['ok',true,'move']]);
});

test('a field mismatch cannot reach the guest, and Pi requires both roles',async()=>{
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  const inputs=[],replies=[],text='private sample';
  const queue=[{text,field:'search',purpose:'file'},{text},{text,field:'content',purpose:'content'}];
  let n=0;
  const actor={snapshot:()=>({id:String(++n),name:'type',args:queue.shift()}),reply:(_,r)=>replies.push(r)};
  await decide({actor,runtime,signal:new AbortController().signal,observation:{jpeg:'before',step:0},
    note(){},step:input=>{inputs.push(input);return {type:'observation',step:1,jpeg:'after'}}});
  assert.deepEqual(inputs,[{action:'TYPING',text}]);
  assert.deepEqual(replies.map(r=>r.status),['field_mismatch_refocus','invalid_input','screen_changed']);
  assert.equal(JSON.stringify(replies).includes(text),false);
  assert.throws(()=>command('type',{field:'unknown',purpose:'unknown',text}),/field_mismatch/);
  assert.throws(()=>command('type',{field:'file',text}),/field_mismatch/);
  assert.throws(()=>command('type',{}),/invalid input/);
});

test('a shortcut loop on unchanged pixels is interrupted without blocking a new strategy',async()=>{
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const {InputGuard}=require('../FlagDive/plugins/computer/live-input.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  const inputs=[],replies=[],keys=['alt+h','alt+h','alt+h','esc','alt+h'];
  let seq=0,observation={step:0,jpeg:'menu'};
  const guard=new InputGuard(),shortcuts=new (require('../FlagDive/plugins/computer/live-input.cjs').ShortcutGuard)(),actor={snapshot:()=>({id:String(++seq),name:'key',args:{key:keys.shift()}}),
    reply:(_,r)=>replies.push(r.status)};
  for(let i=0;i<4;i++){
    observation=await decide({actor,runtime,signal:new AbortController().signal,observation,note(){},guard,shortcuts,bound:true,
      step:input=>{
        inputs.push(input.action);
        return {type:'observation',step:i+1,jpeg:i<2?'menu':'closed'};
      }});
  }
  assert.deepEqual(inputs,['HOTKEY','HOTKEY','PRESS','HOTKEY']);
  assert.deepEqual(replies,['screen_unchanged','screen_unchanged','repeated_without_change','screen_changed','screen_unchanged']);
});

test('blind field read is scoped to one step and suppresses wrong, unknown or cancelled writes',async()=>{
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  const observation={step:4,jpeg:'pixels'},posts=[],replies=[];
  let reads=0,n=0;
  const args={field:'file',purpose:'file',text:'private sample'};
  const actor={snapshot:()=>({id:String(++n),name:'type',args}),reply:(_,r)=>replies.push(r)};
  async function attempt(role){
    const controller=new AbortController();
    actor.inspect=async jpeg=>{
        assert.equal(jpeg,'pixels');
        reads++;
        if(role==='stop')controller.abort();
        if(role==='error')throw Error('connection');
        return role;
      };
    return decide({actor,runtime,signal:controller.signal,observation,note(){},bound:true,
      step:input=>{posts.push(input);return {type:'observation',step:5,jpeg:'after'}}});
  }
  for(const role of ['content','search','none'])assert.equal(await attempt(role),null);
  await assert.rejects(attempt('error'),/connection/);
  assert.equal(reads,4);
  assert.equal(replies.filter(r=>!r.posted).length,13);
  assert.equal(JSON.stringify(replies).includes(args.text),false);
  await assert.rejects(attempt('stop'),{name:'AbortError'});
  assert.deepEqual(posts,[]);
  assert.equal((await attempt('file')).step,5);
  assert.deepEqual(posts,[{action:'TYPING',text:args.text}]);
});

test('a field-only inspection session cannot advertise any desktop action',()=>{
  const {Realtime}=require('../FlagDive/solo/realtime.cjs');
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const options={scope:'verified',taskPrompt:'Identify focus.',quiet:true,omni:true,hz:1,
    screenshotPolicy:'inspect',transport(){},emit(){},onClose(){}};
  assert.deepEqual(toolsFor('inspect').map(t=>t.name),['field']);
  assert.throws(()=>new Realtime({...options,tools:toolsFor('bound')}),/invalid policy/);
  assert.throws(()=>new Realtime({...options,screenshotPolicy:'slots',tools:toolsFor('inspect')}),/invalid policy/);
  assert.throws(()=>new Realtime({...options,screenshotPolicy:'evidence',tools:toolsFor('bound')}),/invalid policy/);
  assert.throws(()=>new Realtime({...options,screenshotPolicy:'confirm',tools:toolsFor('bound')}),/invalid policy/);
  assert.throws(()=>new Realtime({...options,screenshotPolicy:'bound',tools:toolsFor('evidence')}),/invalid policy/);
  assert.throws(()=>new Realtime({...options,tools:toolsFor('evidence')}),/invalid policy/);
});

test('a second look maps only visible pixels, even near clipped edges',()=>{
  const {region,restore}=require('../FlagDive/plugins/computer/point-review.cjs');
  const {point}=require('../FlagDive/plugins/computer/live-input.cjs');
  for(const scale of [1,2])for(const x of [0,1,197,250,500,741,999,1000]){
    const box=region(x+','+(1000-x),1920,1080,scale);
    for(let n=0;n<=1000;n++){
      const value=n+','+(1000-n);
      const [cx,cy]=point(value,box.width,box.height);
      const [fx,fy]=point(restore(value,box,1920,1080),1920,1080);
      assert.ok(fx>=box.x&&fx<box.x+box.width&&fy>=box.y&&fy<box.y+box.height);
      assert.ok(Math.abs(fx-box.x-cx)<=1&&Math.abs(fy-box.y-cy)<=1);
    }
  }
  assert.throws(()=>region('1500,20',1920,1080,2));
  assert.throws(()=>region('500,200',1920,1080,4));
});

test('the magnified proposal has no authority before ACK or after scene drift',async()=>{
  const {PointReview}=require('../FlagDive/plugins/computer/point-review.cjs');
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const tap=point=>['pointer',{kind:'click',point}];
  for(const [mode,second] of [['fresh',tap('750,250')],['full',tap('750,250')],['early',tap('750,250')],
    ['missing',null],['key',['key',{key:'a'}]],['finish',['finish']],['mixed',[tap('100,100'),['wait']]],
    ['bad',tap('x')],['cancel',null],['before',null],['after',null],['drift',tap('750,250')]]){
    const controller=new AbortController(),streams=[],posts=[],log=[];
    const {transport}=serialTransport(streams,[tap('500,500'),second]);
    const observation={step:0,jpeg:'/9j/AA=='},signal=controller.signal;
    let reads=0;
    const opts={pointReview(){}};
    const note=(t,d)=>{review.event(t,d);log.push(t)};
    const review=new PointReview({width:1920,height:1080,scale:mode==='full'?1:2,signal,note,model,
      render:async()=>{if(mode==='cancel')controller.abort();return '/9j/AQ=='},
      match:async jpeg=>{assert.equal(jpeg,observation.jpeg);return ++reads!==({before:1,after:2,drift:3})[mode]}});
    const actor=reviewedSession('private goal',note,controller,transport,4,opts);
    if(mode==='early'){
      let n=0;
      actor.receiptFence=()=>++n===2?()=>false:()=>true;
    }
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',opts)}]});
    review.bind(actor,runtime);
    await actor.connect();
    const run=()=>decide({actor,runtime,signal,observation,bound:true,note,
      step(input){posts.push(input);return {type:'observation',jpeg:'/9j/Ag==',step:1}}});
    if(mode==='cancel'){await assert.rejects(run,/abort/i);assert.equal(posts.length,0);continue}
    const outcome=await run();
    assert.deepEqual(posts,mode==='fresh'?[{action:'CLICK',x:1199,y:406}]:
      mode==='full'?[{action:'CLICK',x:1439,y:270}]:mode==='mixed'?[{action:'CLICK',x:578,y:325}]:[],mode);
    await actor.finish(outcome?.jpeg??observation.jpeg);
    assert.equal(streams.length,1);
    const results=streams[0].filter(e=>e.item?.type==='function_call_output').map(e=>JSON.parse(e.item.output));
    assert.equal(results[0].posted,false);
    assert.equal(results.filter(r=>r.posted).length,posts.length);
    assert.equal(log.filter(t=>t==='tool_call').length,log.filter(t=>t==='tool.applied').length);
  }
});

test('review keeps one click, retires passive tails and reacquires only from full pixels',async()=>{
  const {PointReview}=require('../FlagDive/plugins/computer/point-review.cjs');
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const tap=point=>['pointer',{kind:'click',point}],a=tap('500,500'),b=tap('750,250'),c=tap('100,900');
  const wait=['wait'],finish=['finish'],key=['key',{key:'Tab'}];
  const full='/9j/AA==',detail='/9j/AQ==',after='/9j/Ag==';
  for(const [name,script,expected,late] of [
    ['tails',[a,[b,wait,finish]],[[1199,406]]],
    ['finish',[a,[b,finish]],[[1199,406]]],
    ['mixed input',[a,[b,key],c],[[192,971]]],
    ['missing',[a,null,c],[[192,971]]],
    ['malformed',[a,tap('x'),c],[[192,971]]],
    ['untrusted tail',[a,[b,['wait',{extra:1}]],c],[[192,971]]],
    ['second conflict',[a,[b,key],[c,b],a],[]],
    ['invalid fresh point',[a,key,tap('bad'),c],[]],
    ['declined',[a,['fail'],c],[]],
    ['conflicting first',[[key,a],c],[]],
    ['late ack',[a,[b,key],c],[],2],
    ['cancelled',[a,[b,wait,finish],c],[]],
    ['incomplete',[a,b,c],[]],
    ['failed',[a,b,c],[]],
    ['drift',[a,key,c],[]],
    ['repeat',[a,a,a,c],[[961,541],[192,971]]],
    ['late relocation',[a,a,c],[[961,541]],2]
  ]){
    const controller=new AbortController(),signal=controller.signal,streams=[],posted=[],events=[];
    const {transport:connect}=serialTransport(streams,script,true,late);
    const transport=()=>{
      const socket=connect();
      if(['cancelled','incomplete','failed'].includes(name))socket.prependListener('message',raw=>{
        const e=JSON.parse(raw);
        if(e.type==='sglang.unit.done'&&e.unit_id==='unit_1')
          socket.emit('message',JSON.stringify({type:'response.done',response:{status:name}}),false);
      });
      return socket;
    };
    const opts={pointReview(){}};
    const note=(type,data)=>{review.event(type,data);events.push(type)};
    let reads=0;
    const review=new PointReview({width:1920,height:1080,scale:2,model,note,signal,
      render:async()=>detail,match:async jpeg=>jpeg===full&&!(name==='drift'&&++reads===3)});
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',opts)}]});
    const actor=reviewedSession('private task',note,controller,transport,4,opts);
    review.bind(actor,runtime);
    await actor.connect();
    try{
      let obs={step:0,jpeg:full};
      do{
        obs=await decide({actor,runtime,signal,observation:obs,bound:true,note,step(input){
          assert.equal(input.action,'CLICK');
          posted.push([input.x,input.y]);
          return {type:'observation',jpeg:posted.length===1&&['repeat','late relocation'].includes(name)?full:after,step:obs.step+1};
        }});
      }while(obs?.jpeg===full&&posted.length===1);
      await actor.finish(obs?.jpeg??full);
      assert.deepEqual(posted,expected,name);
      assert.equal(events.filter(x=>x==='tool_call').length,events.filter(x=>x==='tool.applied').length);
      const wire=streams[0],replies=wire.filter(e=>e.item?.type==='function_call_output');
      const outputs=replies.map(e=>JSON.parse(e.item.output));
      assert.equal(outputs.filter(r=>r.posted).length,posted.length);
      if(name==='tails'){
        assert.deepEqual(replies.map(r=>r.item.call_id),['unit-0','unit-1','unit-1-1','unit-1-2']);
        assert.deepEqual(outputs.map(r=>r.posted),[false,true,false,false]);
      }
      if(name==='mixed input'){
        assert.deepEqual(wire.filter(e=>e.type==='sglang.input_image.append').slice(0,3).map(e=>e.image),[full,detail,full]);
        assert.equal(events.filter(x=>x==='point.reconsider').length,1);
      }
      if(name==='repeat'){
        assert.ok(events.includes('point.repeat')&&events.includes('point.relocated'));
        assert.equal(outputs[1].review,'no_visible_progress_reassess');
      }
    }finally{controller.abort()}
  }
});

test('a visible change retires previous unchanged click positions',()=>{
  const {PointReview}=require('../FlagDive/plugins/computer/point-review.cjs');
  const review=new PointReview({width:1920,height:1080,note(){}});
  const a={action:'CLICK',x:961,y:541},b={...a,x:960,y:540};
  review.feedback(a,false);
  assert.throws(()=>review.check(b),/repeated_without_change/);
  review.feedback({action:'PRESS'},true);
  review.check(b);
});

if(process.env.FD_POINT_PLAYWRIGHT)test('review pixels and actual clicks align under real browser cropping',async t=>{
  const {chromium}=require(process.env.FD_POINT_PLAYWRIGHT);
  const {detailImage,image,post}=require('./browser-options.cjs');
  const {PointReview}=require('../FlagDive/plugins/computer/point-review.cjs');
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1920,height:1080},offline:true});
  const click=value=>['pointer',{point:value.join(','),kind:'click'}];
  for(let i=0;i<20;i++){
    const x=120+(i*977)%1680,y=90+(i*613)%900;
    const aim=[Math.round((x+(i%2?97:-97))*1000/1919),Math.round((y+50)*1000/1079)];
    for(const scale of [1,2]){
      await page.setContent('<body style="margin:0;background:#000"><div style="position:absolute;'+
        'left:'+(x-18)+'px;top:'+(y-18)+'px;background:#0f0;width:36px;height:36px"></div>'+
        '<script>window.hits=[];onpointerdown=e=>hits.push([e.clientX,e.clientY,e.isTrusted])</script>');
      const first=await image(page,0),cancel=new AbortController(),opts={pointReview(){}};
      let observed;
      // Fixture only. Measure the patch on the encoded review image
      // independently of the coordinate conversion under test.
      const render=async(jpeg,box)=>{
        const output=await detailImage(page,jpeg,box);
        observed=await page.evaluate(async data=>{
          const im=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))]));
          const ctx=new OffscreenCanvas(im.width,im.height).getContext('2d');
          ctx.drawImage(im,0,0);
          const bytes=ctx.getImageData(0,0,im.width,im.height).data;
          let sx=0,sy=0,count=0;
          for(let j=0;j<bytes.length;j+=4)if(bytes[j+1]>200){
            sx+=(j/4)%im.width;sy+=Math.floor((j/4)/im.width);count++;
          }
          return [Math.round(1000*sx/count/(im.width-1)),Math.round(1000*sy/count/(im.height-1))];
        },output);
        return output;
      };
      const {transport}=serialTransport([],(_,n)=>n===0?click(aim):n===1?click(observed):null);
      const note=(type,data)=>review.event(type,data);
      const review=new PointReview({width:1920,height:1080,scale,signal:cancel.signal,model,note,render,
        match:async jpeg=>(await image(page,0)).jpeg===jpeg});
      const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',opts)}]});
      const actor=reviewedSession('fixture',note,cancel,transport,4,opts);
      review.bind(actor,runtime);
      try{
        await actor.connect();
        await decide({actor,runtime,signal:cancel.signal,observation:first,bound:true,note,step:async input=>{
          await post(page,input);return {type:'ended'};
        }});
        await actor.finish(first.jpeg);
        const events=await page.evaluate(()=>hits);
        assert.equal(events.length,1);
        const [[px,py,trusted]]=events;
        assert.ok(trusted&&Math.abs(px-x)<=2&&Math.abs(py-y)<=2);
      }finally{cancel.abort()}
    }
  }
  t.diagnostic('20 pairs, full and detail both reached all marked test points within two pixels per axis');
});

function serialTransport(streams,script,textInput=true,deferAck=-1){
  let active=false;
  function transport(){
    assert.equal(active,false);
    active=true;
    const socket=new EventEmitter(),wire=[],ids=[],index=streams.push(wire)-1;
    const fire=(type,data={})=>socket.emit('message',JSON.stringify({type,...data}),false);
    let packets=0;
    Object.assign(socket,{readyState:1,bufferedAmount:0,terminate(){active=false},close(){active=false;socket.emit('close')},
      send(raw){
        const e=JSON.parse(raw);
        wire.push(e);
        if(e.type==='session.update'){
          const granted={native_full_duplex:true,native_unit_ms:1000,tool_result_receipts:true,
            supports_text_injection:textInput,sampling_parameters:['force_listen_count'],
            input_image_format:{max_bytes:524288,types:['image/jpeg'],max_frames_per_unit:1,max_stack_frames:1,max_slice_nums:9}};
          queueMicrotask(()=>fire('session.updated',{session:{...e.session,model,sglang:{...e.session.sglang,granted},
            audio:{input:{format:{rate:16000}},output:{format:{rate:24000}}}}}));
        }
        if(e.item?.call_id)ids.push(e.item.call_id);
        if(e.type==='sglang.input_image.append')queueMicrotask(()=>fire('sglang.input_image.accepted'));
        if(e.type==='input_audio_buffer.append'){
          const seq=packets++;
          queueMicrotask(()=>{
            fire('sglang.input_audio.accepted',{seq,accepted_end_ms:20*(seq+1)});
            if((seq+1)%50)return;
            const unit=Math.floor(seq/50),unit_id='unit_'+unit;
            const replies=ids.splice(0);
            const acknowledge=()=>replies.forEach(call_id=>{
              const item={type:'function_call_output',call_id,status:'completed'};
              fire('conversation.item.added',{item});fire('conversation.item.done',{item,sglang:{unit_id}});
            });
            if(unit!==deferAck)acknowledge();
            if(script){
              const proposal=typeof script==='function'?script(index,unit):script[unit];
              if(proposal){
                const batch=Array.isArray(proposal[0])?proposal:[proposal];
                batch.forEach(([name,args],i)=>fire('response.function_call_arguments.done',{
                  call_id:'unit-'+unit+(i?'-'+i:''),name,arguments:JSON.stringify(args??{})}));
              }
            }else if(!unit&&index!==2)fire('response.function_call_arguments.done',
              {name:index?'field':'type',call_id:'call-'+index,
               arguments:JSON.stringify(index?{role:'search for a query'}:{text:'private marker',field:'file',purpose:'file'})});
            if(unit===deferAck)acknowledge();
            fire('sglang.unit.done',{unit_id,sglang:{media_time:{t_start_ms:unit*1000,duration_ms:1000}}});
          });
        }
        if(e.type==='sglang.input_audio.end')queueMicrotask(()=>fire('sglang.input_audio.drained',
          {consumed_ms:packets*20,accepted_end_ms:packets*20}));
        if(e.type==='session.close')queueMicrotask(()=>fire('session.closed'));
      }});
    queueMicrotask(()=>fire('session.created',{session:{model}}));
    return socket;
  }
  return {transport,isActive:()=>active};
}

test('an unchanged click can hand over only after draining, with a new point vocabulary',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {FirstClickReview}=require('../FlagDive/plugins/computer/repoint.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const {InputGuard}=require('../FlagDive/plugins/computer/live-input.cjs');
  const guard=new InputGuard(),streams=[],posts=[],notes=[],cancel=new AbortController();
  const frame=step=>({type:'observation',step,jpeg:step<2?'/9j/AA==':'/9j/AQ=='});
  const review=new FirstClickReview({signal:cancel.signal,match:async jpeg=>jpeg===frame(0).jpeg});
  const {transport,isActive}=serialTransport(streams,(index,unit)=>{
    if(!index&&unit===0)return [['pointer',{kind:'click',point:'250,500'}],['key',{key:'a'}]];
    if(!index&&unit===1)return ['key',{key:'b'}]; // generated during drain, never posted
    if(index===1&&unit===0)return ['pointer',{kind:'click',point:'900,500'}]; // stale schema
    if(index===1&&unit===1)return ['pointer',{kind:'click',target:'same'}];
    if(index===1&&unit===2)return ['pointer',{kind:'click',target:'fresh'}];
  });
  let actor,runtime;
  const open=async locate=>{
    const options={locate,clickReview:review};
    actor=reviewedSession('original user instruction',(type,d)=>notes.push([type,d]),cancel,transport,4,options);
    runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',options)}]});
    await actor.connect();
  };
  const once=step=>decide({actor,runtime,guard,bound:true,observation:frame(step),signal:cancel.signal,
    note(){},step:async input=>{posts.push(input);return frame(step+1)}});
  await open();
  const after=await once(0);
  await review.reconsider({actor,input:posts[0],before:frame(0),after,replace:async()=>{
    assert.equal(isActive(),false);
    assert.equal(notes.filter(([type])=>type==='tool.applied').length,2);
    assert.equal(notes.filter(([type])=>type==='tool.retired').length,1);
    await open(async({target})=>target==='same'?'250,500':'750,500');
  }});
  const next=await once(1);
  assert.deepEqual(next,frame(2));
  assert.deepEqual(posts,[{action:'CLICK',x:480,y:540},{action:'CLICK',x:1439,y:540}]);
  assert.throws(()=>actor.reply('unknown',{posted:true,status:'screen_changed'}),/unverified_receipt/);
  assert.equal((await actor.finish(next.jpeg)).errors,0);
  assert.equal(isActive(),false);
  assert.equal(streams.length,2);
  for(const [i,wire] of streams.entries()){
    const pointer=wire[0].session.tools.find(t=>t.name==='pointer');
    assert.deepEqual(pointer.parameters.required,['kind',i?'target':'point']);
    const messages=wire.filter(e=>e.item?.type==='message').map(e=>e.item);
    assert.equal(messages.filter(m=>m.role==='user').length,1);
    assert.equal(messages[0].content[0].text,'original user instruction');
    assert.equal(messages.filter(m=>m.role==='system').length,i);
    const replies=wire.filter(e=>e.item?.type==='function_call_output').map(e=>JSON.parse(e.item.output));
    assert.deepEqual(replies.map(r=>r.posted),i?[false,false,true]:[true,false]);
  }
});

test('only a new solitary model wait can renew an expired view, once',async t=>{
  const {Reobserve}=require('../FlagDive/plugins/computer/reobserve.cjs');
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const tap=point=>['pointer',{point,kind:'click'}];
  for(const [mode,answer] of [['fresh',['wait']],['twice',['wait']],['mixed',[['wait'],tap('500,500')]],
    ['early',[tap('250,500'),['wait']]],['key',['key',{key:'a'}]],['write',['type',{field:'value',purpose:'value',text:'test'}]],
    ['finish',['finish']],['malformed',['wait',{irrelevant:'x'}]],['silent',null],['off',['wait']],
    ['unconfirmed',['wait']],['pending',['wait']],['lost',['wait']],['cancel',['wait']],['unknown',['wait']]]){
    const recovery=new Reobserve(),cancel=new AbortController(),streams=[],inputs=[],log=[];
    t.after(()=>cancel.abort());
    const {transport}=serialTransport(streams,[tap('250,250'),answer,tap('750,750'),['wait']]);
    const opts={recovery:mode==='off'?undefined:recovery,checkPointer:async jpeg=>{
      if(mode==='unconfirmed')return false;
      const fresh=jpeg==='/9j/AQ==';
      return recovery.compared(Number(fresh),fresh&&mode!=='twice');
    }};
    const note=(t,d)=>log.push([t,d]);
    const actor=reviewedSession('private goal',note,cancel,transport,4,opts);
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',opts)}]});
    await actor.connect();
    let observation={step:0,jpeg:'/9j/AA=='};
    const run=()=>decide({actor,runtime,signal:cancel.signal,bound:true,note,observation,step(input){
      inputs.push(input);
      if(mode==='unknown')return {type:'observation',step:0,jpeg:'/9j/AA=='};
      return {type:'observation',step:inputs.length,jpeg:'/9j/AQ=='};
    }});
    if(mode==='cancel')actor.passive=()=>{cancel.abort();cancel.signal.throwIfAborted()};
    if(mode==='cancel'){await assert.rejects(run,/abort/i);assert.equal(inputs.length,0);continue}
    if(mode==='unknown'){
      await assert.rejects(run,/Unknown wait outcome/);
      assert.deepEqual(inputs,[{action:'WAIT'}]);
      cancel.abort();
      continue;
    }
    if(['pending','lost'].includes(mode))actor.receiptFence=()=>()=>mode==='pending'?false:null;
    const renewed=await run();
    if(['fresh','twice','pending','lost'].includes(mode)){
      assert.equal(renewed.step,1);
      observation=renewed;
      await run();
      assert.deepEqual(inputs,mode==='fresh'?[{action:'WAIT'},{action:'CLICK',x:1439,y:809}]:[{action:'WAIT'}],mode);
      assert.equal(recovery.available,false);
      assert.equal(log.filter(([k])=>k==='reobserve.offered').length,1);
    }else{
      assert.equal(renewed,null,mode);
      assert.deepEqual(inputs,[],mode);
    }
    if(mode==='lost')cancel.abort();
    else await actor.finish(observation.jpeg);
    assert.equal(streams.length,1);
    const receipts=streams[0].filter(e=>e.item?.type==='function_call_output').map(e=>JSON.parse(e.item.output));
    assert.equal(receipts[0].posted,false);
    assert.equal(receipts[0].status,['off','unconfirmed'].includes(mode)?'scene_changed':'scene_changed_only_wait_can_refresh');
    assert.equal(receipts.filter(r=>r.posted===true).length,inputs.length,mode);
  }
});

test('predeclared read-only unit can admit a unique fresh wait but no other proposal',async t=>{
  const {Reobserve}=require('../FlagDive/plugins/computer/reobserve.cjs');
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const old=['pointer',{kind:'click',point:'250,250'}],wait=['wait'],done=['finish'];
  const key=['key',{key:'a'}],write=['type',{field:'value',purpose:'value',text:'private'}];
  for(const [batch,allowed] of [
    [[old,wait,done],true], [[wait,old],true], [[key,wait],true], [[wait,write],true],
    [[wait],true], [[old,done],false], [[done,wait],false], [[wait,['fail']],false],
    [[wait,wait],false], [[old,['wait',{extra:'bad'}]],false], [[['key',[]],wait],false]
  ]){
    const cancel=new AbortController(),streams=[],inputs=[],events=[];
    t.after(()=>cancel.abort());
    const {transport}=serialTransport(streams,[old,batch,['pointer',{kind:'click',point:'750,750'}]]);
    const recovery=new Reobserve({readOnly:true});
    const opts={recovery,checkPointer:async jpeg=>recovery.compared(inputs.length,jpeg==='/9j/AQ==')};
    const note=(k,v)=>events.push([k,v]);
    const actor=reviewedSession('private goal',note,cancel,transport,4,opts);
    const runtime=createRuntime({note,plugins:[{id:'computer',tools:()=>toolsFor('bound',opts)}]});
    await actor.connect();
    const run=observation=>decide({actor,runtime,signal:cancel.signal,bound:true,note,observation,step(input){
      inputs.push(input);
      return {type:'observation',step:inputs.length,jpeg:'/9j/AQ=='};
    }});
    const first={step:0,jpeg:'/9j/AA=='};
    const refreshed=await run(first);
    assert.equal(!!refreshed,allowed,JSON.stringify(batch));
    if(refreshed)await run(refreshed);
    const stats=await actor.finish((refreshed??first).jpeg);
    assert.equal(stats.errors,0);
    assert.deepEqual(inputs,allowed?[{action:'WAIT'},{action:'CLICK',x:1439,y:809}]:[]);
    const outputs=streams[0].filter(e=>e.item?.type==='function_call_output').map(e=>e.item);
    const ids=batch.map((_,i)=>'unit-1'+(i?'-'+i:''));
    assert.deepEqual(outputs.slice(1,1+batch.length).map(e=>e.call_id),ids);
    const active=outputs.filter(e=>JSON.parse(e.output).posted===true).map(e=>e.call_id);
    assert.deepEqual(active,allowed?[ids[batch.indexOf(wait)],'unit-2']:[]);
    const dispatches=events.filter(([k])=>k==='pi.dispatch').map(([,v])=>v.name);
    assert.deepEqual(dispatches,allowed?['pointer','wait','pointer']:['pointer']);
    assert.equal(events.filter(([k])=>k==='tool.applied').length,outputs.length);
  }
});

test('cancellation and receipts arriving after proposals veto the observation transaction',()=>{
  const {Reobserve}=require('../FlagDive/plugins/computer/reobserve.cjs');
  for(const cause of ['late','cancelled','failed','incomplete']){
    const guard=new Reobserve({readOnly:true});
    let ready=cause!=='late';
    assert.equal(guard.window(()=>true),undefined);
    guard.compared(0,false);
    assert.equal(guard.claim(0),true);
    const window=guard.window(()=>ready);
    assert.equal(guard.window(()=>true),undefined);
    window.event('tool_call',{name:'wait',id:'w',args:{}});
    ready=true;
    if(cause!=='late')window.event('wire',{kind:'response.done',status:cause});
    assert.equal(window.allows('w'),false);
  }
  const guard=new Reobserve({readOnly:true});
  let ready=false;
  guard.observe(1,()=>ready);
  const settled=guard.fence(1);
  guard.proposal();
  ready=true;
  assert.equal(settled(),false);
});

test('renewal requires an explicit mismatch on the current step and matching receipt ownership',()=>{
  const {Reobserve}=require('../FlagDive/plugins/computer/reobserve.cjs');
  const recovery=new Reobserve();
  assert.throws(()=>recovery.compared(1,null));
  recovery.compared(1,true);
  assert.equal(recovery.claim(1),false);
  recovery.compared(1,false);
  assert.equal(recovery.claim(2),false);
  assert.equal(recovery.claim(1),true);
  recovery.compared(2,false);
  assert.equal(recovery.claim(2),false);
  let ready=false;
  recovery.observe(2,()=>ready);
  assert.throws(()=>recovery.fence(1));
  assert.equal(recovery.fence(2)(),false);
  ready=true;
  assert.equal(recovery.fence(2)(),true);
  assert.equal(recovery.fence(2),undefined);
});

// Transport fixture only. The paired browser test exercises the real dispatcher,
// screenshots and mouse events, not a model's ability to find either button.
if(process.env.FD_REOBSERVE_PLAYWRIGHT)test('moving controls never receive a click at the revoked point',async t=>{
  const {chromium}=require(process.env.FD_REOBSERVE_PLAYWRIGHT);
  const {image,post,checkedView}=require('./browser-options.cjs');
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const tap=p=>['pointer',{kind:'click',point:p.join(',')}];
  const box=([x,y])=>'left:'+x/10+'%;top:'+y/10+'%';
  for(let i=0;i<20;i++){
    const seed=require('node:crypto').createHash('sha256').update('swap-'+i).digest();
    const first=[100+seed[0],100+3*seed[1]],last=[600+seed[2],100+3*seed[3]];
    if(seed[4]&1)first[0]+=500,last[0]-=500;
    let baseline;
    const arms=['off','solo','mixed','readonly'];
    for(let n=0;n<arms.length;n++){
      const arm=arms[(i+n)%arms.length];
      const renew=arm==='solo'||arm==='readonly';
      const page=await browser.newPage({viewport:{width:1920,height:1080},offline:true});
      const cancel=new AbortController();
      try{
        await page.setContent('<style>button{position:absolute;transform:translate(-50%,-50%);'+
          'width:160px;height:80px;font-size:28px}#a{background:#08f}</style>'+
          '<button id="a" style="'+box(first)+'">Blue</button><button id="b" style="'+box(last)+'">Gray</button>'+
          '<script>window.hits=[];document.addEventListener("pointerdown",e=>hits.push(e.target.id))</script>');
        let observation=await image(page,0);
        baseline??=observation.jpeg;
        assert.ok(observation.jpeg===baseline);
        // Move both controls after the capture, before dispatch.
        await page.evaluate(()=>{
          const [a,b]=document.querySelectorAll('button');
          const old=a.style.cssText;a.style.cssText=b.style.cssText;b.style.cssText=old;
        });
        const streams=[],inputs=[],note=()=>{};
        const batch=arm==='solo'?['wait']:[tap(first),['wait'],['finish']];
        const {transport}=serialTransport(streams,[tap(first),batch,tap(last)]);
        const opts=checkedView(page,()=>inputs.length,arm!=='off',note,arm==='readonly');
        const actor=reviewedSession('Click the blue button',note,cancel,transport,4,opts);
        const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',opts)}]});
        await actor.connect();
        let refreshed;
        for(let n=0;n<2;n++){
          const next=await decide({actor,runtime,signal:cancel.signal,bound:true,note,observation,async step(input){
            inputs.push(input.action);
            await post(page,input);
            return image(page,inputs.length);
          }});
          if(!next)break;
          if(!n)refreshed=next.jpeg;
          observation=next;
        }
        await actor.finish(observation.jpeg);
        assert.deepEqual(inputs,renew?['WAIT','CLICK']:[]);
        assert.deepEqual(await page.evaluate(()=>window.hits),renew?['a']:[]);
        const frames=streams[0].filter(e=>e.type==='sglang.input_image.append').map(e=>e.image);
        assert.ok(frames[0]===baseline);
        if(renew)assert.ok(frames[1]===baseline&&refreshed!==baseline&&frames[2]===refreshed);
      }finally{cancel.abort();await page.close()}
    }
  }
  t.diagnostic('20 layouts × 4 scripted arms, 0 revoked clicks, 40 fresh clicks, 40 stops');
});

if(process.env.FD_REOBSERVE_PLAYWRIGHT)test('a refreshed screen can expire again before DONE',async t=>{
  const {chromium}=require(process.env.FD_REOBSERVE_PLAYWRIGHT);
  const {image,checkedView}=require('./browser-options.cjs');
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:960,height:540},offline:true});
  const note=()=>{};
  for(let i=0;i<20;i++){
    let baseline;
    for(const changed of [!!(i%2),!(i%2)]){
      await page.setContent('<button style="margin-left:'+i*26+'px">Initial</button>');
      const first=await image(page,0);
      baseline??=first.jpeg;
      assert.ok(first.jpeg===baseline);
      await page.locator('button').evaluate(e=>e.textContent='Updated');
      const cancel=new AbortController(),posts=[];
      try{
        const {transport}=serialTransport([],[['pointer',{kind:'click',point:'500,500'}],['wait'],['finish']]);
        const opts=checkedView(page,()=>posts.length,true,note,true);
        opts.checkFinish=async jpeg=>jpeg===(await image(page,posts.length)).jpeg;
        const actor=reviewedSession('private goal',note,cancel,transport,4,opts);
        const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',opts)}]});
        const run=observation=>decide({actor,runtime,signal:cancel.signal,bound:true,note,observation,
          async step(input){
            posts.push(input.action);
            return input.action==='DONE'?{type:'ended'}:image(page,posts.length);
          }});
        await actor.connect();
        const refreshed=await run(first);
        assert.deepEqual(posts,['WAIT']);
        if(changed)await page.locator('button').evaluate(e=>e.textContent='Updated again');
        const end=await run(refreshed);
        assert.deepEqual(posts,changed?['WAIT']:['WAIT','DONE']);
        assert.deepEqual(end,changed?null:{type:'ended'});
        await actor.finish(refreshed.jpeg);
      }finally{cancel.abort()}
    }
  }
  t.diagnostic('20 scripted pairs after refresh, 20 changed claims blocked, 20 stable claims forwarded');
});

test('only a fresh, separately validated proposal can leave a stalled opening',async()=>{
  const {toolsFor,reviewedSession}=require('../benchmarks/verified.cjs');
  const {OpeningDecision}=require('../FlagDive/plugins/computer/opening.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const mode of ['refusal','idle','permission','stale','late','cancel','invalid','typed','unknown']){
    const streams=[],seen=[],posted=[],cancel=new AbortController();
    const signal=cancel.signal;
    const observation={type:'observation',step:0,jpeg:'/9j/AA=='};
    const {transport,isActive}=serialTransport(streams,(i,u)=>{
      if(!i){
        if(mode==='idle')return;
        if(u===2)return ['pointer',{point:'250,500'}];
        if(u===3)return ['key',{key:'a'}]; // old drain
      }
      if(i===1&&!u){
        if(mode==='invalid')return ['click',{point:'750,500',kind:'click'}];
        if(mode==='typed')return ['type',{text:'draft',field:'content',purpose:'content'}];
        return ['click',{point:'750,500'}];
      }
      if(mode==='typed'&&i===2&&!u)return ['field',{role:'none if unclear'}];
    });
    let actor,runtime,reads=0;
    const note=(name,event)=>seen.push([name,event]);
    const connect=async splitPointer=>{
      assert.equal(isActive(),false);
      const options={splitPointer,matchView:async()=>mode!=='late',checkPointer:async()=>true};
      actor=reviewedSession('request',note,cancel,transport,4,options);
      runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',options)}],note});
      await actor.connect();
      return {actor,runtime};
    };
    const opening=new OpeningDecision({signal,note,replace:()=>connect(true),match:async()=>{
      reads++;
      if(reads===2&&mode==='cancel')cancel.abort(Error('takeover'));
      return mode!=='stale'||reads!==2;
    }});
    await connect(false);
    if(mode==='permission')opening.rejected('operator_veto',true);
    const pending=decide({actor,runtime,opening,bound:true,signal,note,observation,
      step:async input=>{
        posted.push(input);
        if(mode==='unknown')throw Error('unknown effect');
        return {...observation,step:1};
      }});
    if(mode==='cancel'||mode==='unknown'){
      await assert.rejects(pending,mode==='cancel'?/takeover/:/unknown effect/);
      cancel.abort();
    }else{
      const outcome=await pending;
      assert.equal(outcome?.step,['refusal','idle'].includes(mode)?1:undefined);
      assert.equal((await actor.finish(observation.jpeg)).errors,0);
    }
    if(mode==='typed')assert.ok(seen.some(([type])=>type==='focus.read'));
    assert.equal(posted.length,['refusal','idle','unknown'].includes(mode)?1:0);
    if(posted.length)assert.deepEqual(posted[0],{action:'CLICK',x:1439,y:540});
    assert.equal(seen.filter(([type])=>type==='opening.ready').length,
      ['permission','stale','cancel'].includes(mode)?0:1);
    if(streams.length>1){
      const declared=i=>streams[i][0].session.tools.map(t=>t.name);
      assert.ok(declared(0).includes('pointer')&&!declared(0).includes('click'));
      assert.ok(!declared(1).includes('pointer')&&declared(1).includes('click'));
      assert.deepEqual(streams[1].filter(m=>m.item?.type==='message').map(m=>m.item.content[0].text),['request']);
      if(mode!=='idle')assert.ok(seen.some(([t])=>t==='tool.retired'));
    }
    assert.equal(isActive(),false);
    assert.equal(await opening.renew(actor,observation),undefined);
  }
});

test('mixed waits never grant a second input or reuse one from a previous screen',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const separateWait of [false,true]){
    const streams=[],posts=[],cancel=new AbortController();
    const {transport}=serialTransport(streams,[
      [['wait'],['key',{key:'a'}]],
      [['key',{key:'b'}],['wait'],['key',{key:'c'}]]
    ]);
    const opts={separateWait,auditKeys:true},relations=[];
    const actor=reviewedSession('private task',(t,d)=>{if(t==='key.compared')relations.push(d)},cancel,transport,4,opts);
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',opts)}]});
    await actor.connect();
    const wait=streams[0][0].session.tools.find(t=>t.name==='wait');
    assert.equal(wait.description.includes('Call alone'),separateWait);
    let observation={step:0,jpeg:'/9j/AA=='};
    for(let i=1;i<=2;i++)observation=await decide({actor,runtime,signal:cancel.signal,bound:true,
      observation,note(){},step(input){
        posts.push(input);
        return {type:'observation',step:i,jpeg:i===1?'/9j/AQ==':'/9j/Ag=='};
      }});
    await actor.finish(observation.jpeg);
    assert.deepEqual(posts,[{action:'WAIT'},{action:'PRESS',key:'b'}]);
    assert.deepEqual(relations,[{relation:'different'}]);
    const replies=streams[0].filter(m=>m.item?.type==='function_call_output').map(m=>JSON.parse(m.item.output));
    const status=separateWait?'wait_must_be_alone_reassess_next_screen':'one_action_per_step';
    assert.deepEqual(replies.map(r=>r.posted),[true,false,true,false,false]);
    assert.deepEqual(replies.filter(r=>!r.posted).map(r=>r.status),[status,status,'one_action_per_step']);
  }
});

test('a stale target can request one fresh decision but cannot carry its input across screens',async()=>{
  const {reviewedSession,toolsFor,decide}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const mode of ['fresh','off','revoked','same','unstable','late','again','cancel','pending','unknown']){
    const streams=[],sent=[],cancel=new AbortController(),events=[];
    const old='/9j/AA==',fresh='/9j/AQ==';
    const pointer=['pointer',{kind:'click',target:'one control'}];
    const {transport}=serialTransport(streams,[pointer,mode==='again'?pointer:['key',{key:'tab'}]]);
    let captures=0,checks=0;
    const options={
      locate:async()=>{throw Error('scene_changed')},
      refreshView:mode==='off'?undefined:async()=>{
        captures++;
        if(mode==='cancel')cancel.abort();
        return mode==='same'?old:mode==='revoked'?null:fresh;
      },
      matchView:async jpeg=>{
        checks++;
        return jpeg===fresh&&mode!=='unstable'&&(mode!=='late'||checks===1);
      }
    };
    const note=(kind,data)=>events.push([kind,data]);
    const actor=reviewedSession('private task',note,cancel,transport,4,options);
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',options)}]});
    await actor.connect();
    const choose=observation=>decide({actor,runtime,note,observation,signal:cancel.signal,bound:true,
      step(input){
        sent.push(input);
        if(mode==='unknown')throw Error('unknown outcome');
        return {type:'ended'};
      }});
    const first=choose({type:'observation',jpeg:old,step:3});
    if(mode==='cancel'){
      await assert.rejects(first,/abort/i);
      assert.equal(sent.length,0);
      continue;
    }
    const next=await first;
    assert.equal(sent.length,0);
    if(['off','revoked','same','unstable'].includes(mode))assert.equal(next,null);
    else{
      assert.deepEqual(next,{type:'observation',jpeg:fresh,step:3,reobserved:true});
      if(mode==='pending')actor.receiptFence=()=>()=>false;
      if(mode==='unknown'){
        await assert.rejects(choose(next),/unknown outcome/);
        cancel.abort();
        assert.equal(sent.length,1);
        assert.equal(captures,1);
        continue;
      }
      assert.deepEqual(await choose(next),mode==='fresh'?{type:'ended'}:null);
      assert.equal(await actor.reobserve(next),null);
    }
    assert.equal((await actor.finish(next?.jpeg??old)).errors,0);
    assert.equal(captures,mode==='off'?0:1);
    assert.deepEqual(sent,mode==='fresh'?[{action:'PRESS',key:'tab'}]:[]);
    const outputs=streams[0].filter(e=>e.item?.call_id).map(e=>JSON.parse(e.item.output));
    assert.deepEqual(outputs[0],{posted:false,status:'scene_changed'});
    assert.equal(outputs.filter(r=>r.posted).length,sent.length);
    assert.equal(events.filter(([kind])=>kind==='decision.reobserved').length,Number(!!next));
  }
});

test('key progress requires adjacent observed named presses and freezes ACKs at the first proposal',()=>{
  const {KeyProgress}=require('../FlagDive/plugins/computer/key-progress.cjs');
  for(const mode of ['same','firstLate','late','noView','refused','hotkey','wait','changed','otherScreen','different','silent','unknown']){
    const memory=new KeyProgress(),ledger=new Map([['x','applied'],['y','applied']]);
    const press={action:'PRESS',key:'down'};
    const record=(input=press,scene='image',status='screen_unchanged')=>memory.record(input,scene,status);
    memory.offer('first',ledger);
    assert.equal(record().review,false);
    if(mode==='silent')memory.clear();
    if(mode==='wait')record({action:'WAIT'});
    if(mode==='refused')record(null);
    if(mode==='hotkey')record({action:'HOTKEY',keys:['ctrl','x']});
    if(mode==='unknown')record(press,'image','stepped');
    if(mode==='late'||mode==='firstLate')ledger.set(mode==='late'?'y':'x','sent');
    memory.offer('second',ledger);
    ledger.set('x','applied');
    ledger.set('y','applied');
    const event=record(mode==='different'?{action:'PRESS',key:'up'}:press,
      mode==='noView'?null:mode==='otherScreen'?'other':'image',mode==='changed'?'screen_changed':'screen_unchanged');
    assert.equal(!!event?.review,mode==='same',mode);
    if(mode==='same'||mode==='late'){
      for(let i=0;i<16;i++){
        if(i===0)ledger.set('x','sent');
        memory.offer('next',ledger);
        ledger.set('x','applied');
        assert.equal(record().review,false);
      }
    }
  }
});

test('key progress is optional feedback only, never replays, coalesces or discloses a key',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const reviewKeys of [false,true]){
    const script=['ArrowDown','down','Down','a','a','space','space','up','up','up','up'].map(key=>['key',{key}]);
    script[1]=[script[1],['key',{key:'delete'}]];
    const streams=[],posts=[],effects=[],cancel=new AbortController();
    const {transport}=serialTransport(streams,script);
    const actor=reviewedSession('fixture',(type,e)=>{if(type==='key.effect')effects.push(e)},
      cancel,transport,4,{reviewKeys});
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
    await actor.connect();
    let observation={step:0,jpeg:'/9j/AA=='};
    for(let i=0;i<script.length;i++){
      observation=await decide({actor,runtime,signal:cancel.signal,observation,bound:true,note(){},
        step(input){
          posts.push(input.key);
          return {type:'observation',step:i+1,jpeg:i===8?'/9j/AQ==':observation.jpeg};
        }});
    }
    const stats=await actor.finish(observation.jpeg);
    assert.equal(stats.errors,0);
    assert.deepEqual(posts,['down','down','down','a','a','space','space','up','up','up','up']);
    const answers=streams[0].filter(e=>e.item?.call_id).map(e=>[e.item.call_id,JSON.parse(e.item.output)]);
    assert.equal(answers.length,script.length+1);
    assert.deepEqual(answers.filter(([,r])=>r.review).map(([id])=>id),reviewKeys?['unit-1','unit-10']:[]);
    assert.deepEqual(answers.filter(([,r])=>!r.posted).map(([id])=>id),['unit-1-1']);
    assert.equal(effects.length,script.length);
    assert.deepEqual(effects.filter(e=>e.review).map(e=>e.unit),[2,11]);
    assert.equal(effects.filter(e=>e.prompt).length,reviewKeys?2:0);
    assert.equal(effects.filter(e=>e.relation==='printable').length,4);
    assert.ok(!/down|delete|space|"a"|"up"|\/9j\//i.test(JSON.stringify([effects,answers])));
    for(const [,r] of answers)if(r.review)assert.deepEqual(r,{action:'key',posted:true,
      status:'screen_unchanged',review:'same_key_twice_no_visible_change_reassess'});
  }
});

test('key review never crosses a receipt kind or policy boundary',()=>{
  const {receipt}=require('../FlagDive/solo/omni.cjs');
  const prompt={posted:true,status:'screen_unchanged',action:'key',review:'same_key_twice_no_visible_change_reassess'};
  for(const change of [{action:'type'},{posted:false},{status:'screen_changed'},{review:'other'}])
    assert.equal(receipt({...prompt,...change}).review,undefined);
  const probe=(flag,policy='bound')=>require('node:child_process').spawnSync(process.execPath,
    [require.resolve('../benchmarks/verified.cjs'),'--profile'],{env:{...process.env,
      FD_OSWORLD_TRACK:'solo',FD_OSWORLD_POLICY:policy,FD_OSWORLD_REVIEW_KEYS:flag}});
  const standard=JSON.parse(probe('0').stdout),review=JSON.parse(probe('1').stdout);
  assert.equal(standard.reviewKeys,false);
  assert.equal(review.reviewKeys,true);
  assert.notEqual(standard.actorHash,review.actorHash);
  assert.notEqual(probe('true').status,0);
  assert.notEqual(probe('1','focus').status,0);
});

if(process.env.FD_KEY_PLAYWRIGHT)test('unchanged pixels can hide real input or cursor movement in Chromium',async()=>{
  const {chromium}=require(process.env.FD_KEY_PLAYWRIGHT);
  const {image,post}=require('./browser-options.cjs');
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const browser=await chromium.launch();
  try{
    for(const mode of ['edge','moving','visible','printable']){
      const page=await browser.newPage({viewport:{width:1920,height:1080},offline:true});
      try{
        const visible=mode==='visible',typing=mode==='printable';
        await page.setContent(visible?'<select size="4" style="font-size:32px"><option>A<option>B<option>C<option>D</select>':
          '<input style="caret-color:transparent;font-size:24px" value="abcdef">');
        await page.evaluate(start=>{
          const el=document.querySelector('input,select');
          el.focus();
          if(el.tagName==='INPUT')el.setSelectionRange(start,start);
          else el.selectedIndex=0;
        },mode==='edge'?0:6);
        const streams=[],effects=[],cancel=new AbortController();
        const script=Array.from({length:3},()=>['key',{key:visible?'down':typing?'a':'left'}]);
        const {transport}=serialTransport(streams,script);
        const actor=reviewedSession('local fixture',(t,d)=>{if(t==='key.effect')effects.push(d)},
          cancel,transport,4,{reviewKeys:true});
        const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
        await actor.connect();
        let observation=await image(page,0);
        for(let step=1;step<=3;step++)observation=await decide({
          actor,runtime,signal:cancel.signal,observation,bound:true,note(){},
          async step(input){await post(page,input);return image(page,step)}
        });
        await actor.finish(observation.jpeg);
        // Only the independent check reads application state after dispatch ends.
        const final=await page.evaluate(()=>document.querySelector('input')?.selectionStart??
          document.querySelector('select').selectedIndex);
        assert.equal(final,{edge:0,moving:3,visible:3,printable:9}[mode]);
        assert.equal(effects.length,3);
        assert.equal(effects.filter(e=>e.prompt).length,visible||typing?0:1);
        assert.equal(effects.filter(e=>e.unchanged).length,visible||typing?0:3);
      }finally{await page.close()}
    }
  }finally{await browser.close()}
});

test('wait conflicts report only a known completed wait, without reusing an old input',async()=>{
  const {reviewedSession}=require('../benchmarks/verified.cjs');
  const wait=['wait'],key=['key',{key:'down'}];
  for(const mode of ['off','same','changed','refused','unknown','justWait','reversed','finish','cancel']){
    const streams=[],cancel=new AbortController(),events=[];
    const batch=mode==='justWait'?[wait,wait]:mode==='reversed'?[key,wait]:
      mode==='finish'?[wait,['finish']]:[wait,key,wait];
    const {transport}=serialTransport(streams,[batch,['key',{key:'tab'}],wait]);
    const actor=reviewedSession('private task',t=>events.push(t),cancel,transport,4,{reviewWait:mode!=='off'});
    await actor.connect();
    const jpeg='/9j/AA==',first=await actor.snapshot(jpeg);
    if(mode==='cancel'){
      cancel.abort();
      await assert.rejects(async()=>actor.snapshot(jpeg),/abort/i);
      assert.ok(!events.includes('wait.conflict'));
      continue;
    }
    const status=mode==='changed'?'screen_changed':mode==='unknown'?'stepped':'screen_unchanged';
    assert.equal(actor.reply(first.id,{posted:mode!=='refused',action:first.name,status}),true);
    const fresh=await actor.snapshot(jpeg);
    assert.deepEqual(fresh.args,{key:'tab'});
    actor.reply(fresh.id,{posted:true,action:'key',status:'screen_changed'});
    const last=await actor.snapshot(jpeg);
    actor.reply(last.id,{posted:true,action:'wait',status:'screen_unchanged'});
    assert.equal((await actor.finish(jpeg)).errors,0);
    const replies=streams[0].filter(e=>e.item?.call_id);
    assert.deepEqual(replies.map(r=>r.item.call_id),[...batch.map((_,i)=>'unit-0'+(i?'-'+i:'')),'unit-1','unit-2']);
    const outputs=replies.map(e=>JSON.parse(e.item.output));
    assert.ok(outputs.slice(1,batch.length).every(r=>r.posted===false));
    const expected=['changed','same'].includes(mode);
    assert.equal(events.filter(t=>t==='wait.conflict').length,Number(expected));
    assert.equal(outputs[0].review,expected?'wait_only_no_input_sent_choose_one_on_current_screen':undefined);
    assert.ok(outputs.slice(1).every(r=>!r.review));
    assert.ok(!JSON.stringify(outputs).includes('down'));
  }
});

test('last observation can report a single terminal claim but cannot submit another input',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {Navigation}=require('./browser-options.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const key=['key',{key:'down'}],jpeg='/9j/AA==';
  for(const [batch,expected,stale] of [
    [['finish'],'finish'],[['fail'],'fail'],[['finish',{extra:true}]],[[key,['finish']]],
    [[['finish'],key]],[[['finish'],['finish']]],[[key,key]],[undefined],
    [['finish'],undefined,1],[['finish'],undefined,2],[['finish'],undefined,3],[[['key','bad'],['finish']]],
  ]){
    const streams=[],cancel=new AbortController(),events=[],navigation=new Navigation();
    const {transport,isActive}=serialTransport(streams,[[key,key],batch,['finish']]);
    const note=(name,data)=>events.push([name,data]);
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}],note});
    let checks=0;
    const actor=reviewedSession('private task',note,cancel,transport,4,
      {navigation,matchView:async view=>view===jpeg&&++checks!==stale});
    await actor.connect();
    const proposal=await actor.snapshot(jpeg);
    assert.equal(proposal.name,'key');
    assert.equal(actor.reply(proposal.id,{posted:true,status:'screen_changed'}),true);
    const stats=await actor.finish(jpeg,runtime);
    assert.equal(stats.errors,0);
    assert.equal(stats.report.claim,expected??'unavailable');
    assert.equal(stats.report.units,stale===1?0:1);
    assert.equal(isActive(),false);
    assert.equal(navigation.take(),undefined);
    assert.throws(()=>actor.snapshot(jpeg),/closing/);
    const outputs=streams[0].filter(e=>e.item?.call_id).map(e=>JSON.parse(e.item.output));
    assert.equal(outputs.filter(r=>r.posted).length,1);
    const dispatched=events.filter(([n])=>n==='pi.dispatch').map(([,d])=>d.name);
    assert.deepEqual(dispatched,expected?[expected]:stale>1?['finish']:[]);
    assert.equal(events.some(([n])=>n==='idle.review'),false);
  }
});

test('cancellation during the closing screen check cannot produce a claim',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const {transport,isActive}=serialTransport([],[['finish']]);
  const cancel=new AbortController();
  let checks=0;
  const actor=reviewedSession('test',()=>{},cancel,transport,4,{
    async matchView(){
      if(++checks===2)cancel.abort();
      return true;
    }
  });
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  await actor.connect();
  await assert.rejects(actor.finish('/9j/AA==',runtime),/abort/i);
  assert.equal(isActive(),false);
});

test('isolated navigation groups stay serial, view-bound, short and revocable',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {Navigation}=require('./browser-options.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const mode of ['ok','noEffect','stale','expired','stop','limit','tab','mutate','shortcut','excess','conflict']){
    const streams=[],posts=[],cancel=new AbortController(),navigation=new Navigation();
    const group=['down','down','tab'];
    if(mode==='tab')group[1]='tab';
    if(mode==='mutate')group[2]='delete';
    if(mode==='shortcut')group[2]='ctrl+s';
    if(mode==='excess')group.push('down');
    const batch=group.map(key=>['key',{key}]);
    if(mode==='conflict')batch.push(['finish']);
    const {transport,isActive}=serialTransport(streams,[batch]);
    const actor=reviewedSession('private task',()=>{},cancel,transport,4,
      {navigation,matchView:()=>mode!=='stale'});
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
    await actor.connect();
    let obs={step:0,jpeg:'/9j/AA=='};
    const once=()=>decide({actor,runtime,signal:cancel.signal,bound:true,observation:obs,note(){},
      step(input){
        posts.push(input.key);
        return {type:'observation',step:posts.length,jpeg:mode==='noEffect'?obs.jpeg:
          Buffer.from([255,216,255,posts.length]).toString('base64')};
      }});
    obs=await once();
    if(mode==='expired')navigation.deadline=0;
    if(mode==='stop'){
      cancel.abort();
      await assert.rejects(once(),/abort/i);
    }else{
      if(mode!=='limit')for(let i=0;i<2;i++){
        const next=await once();
        if(!next)break;
        obs=next;
      }
      await actor.finish(obs.jpeg);
      const replies=streams[0].filter(m=>m.item?.type==='function_call_output').map(m=>JSON.parse(m.item.output));
      assert.equal(replies.length,batch.length);
      assert.equal(replies.filter(r=>r.posted).length,posts.length);
    }
    assert.equal(isActive(),false);
    assert.deepEqual(posts,mode==='ok'?['down','down','tab']:['down'],mode);
    assert.equal(navigation.tail.length,0);
  }
});

test('a declined mixed finish can advance one reminder but cannot synthesize an action',async()=>{
  const {reviewedSession}=require('../benchmarks/verified.cjs');
  for(const mode of ['idle','new','refused','wait','disabled','drain','ordinary']){
    const streams=[],events=[],cancel=new AbortController(),jpeg='/9j/AA==';
    const first=mode==='wait'?['wait']:['key',{key:'a'}];
    const {transport}=serialTransport(streams,[mode==='ordinary'?first:[first,['finish']],
      mode==='new'?['finish']:null]);
    const actor=reviewedSession('private task',(type,data)=>events.push({type,...data}),
      cancel,transport,4,{reviewMixed:mode!=='disabled'});
    await actor.connect();
    const input=await actor.snapshot(jpeg);
    assert.equal(input.name,first[0]);
    assert.equal(actor.reply(input.id,{posted:mode!=='refused',action:input.name,status:
      mode==='refused'?'scene_changed':'screen_unchanged'}),true);
    if(mode!=='drain'){
      const fresh=await actor.snapshot('/9j/AQ==');
      if(mode==='new'){
        assert.equal(fresh.name,'finish');
        actor.reply(fresh.id,{posted:true,status:'stepped'});
      }else{
        assert.equal(fresh,null);
        assert.equal(await actor.snapshot('/9j/AQ=='),null);
      }
    }
    await actor.finish(jpeg);
    const reminders=events.filter(e=>e.type==='idle.review');
    assert.deepEqual(reminders.map(r=>r.unit),mode==='drain'||mode==='new'?[]:[mode==='idle'?2:3]);
    assert.equal(events.filter(e=>e.type==='finish.reconsider').length,Number(mode==='idle'));
    if(mode==='idle'){
      const before=events.slice(0,events.findIndex(e=>e.type==='finish.reconsider'));
      assert.equal(before.filter(e=>e.type==='tool.applied').length,2);
      assert.equal(before.filter(e=>e.type==='unit.done').length,2);
    }
    assert.equal(streams.length,1);
  }
});

test('pre-input request controls keep the original language and passive cases in the denominator',()=>{
  const {plan}=require('../benchmarks/request-probe.cjs');
  const data=require('node:fs').readFileSync(require.resolve('../benchmarks/cold-requests.csv'),'utf8').trim();
  const [columns,...rows]=data.split(/\r?\n/).map(line=>line.split(','));
  const inputs=plan().filter(r=>!r.labeled);
  assert.equal(rows.length,2*inputs.length);
  for(const [index,values] of rows.entries()){
    assert.equal(values.length,columns.length);
    const r=Object.fromEntries(columns.map((k,i)=>[k,values[i]]));
    const request=inputs[Math.floor(index/2)];
    assert.equal(+r.request,request.i);
    assert.equal(+r.passive,+request.passive);
    assert.equal(r.mode,['base','cold'][(index+request.i)%2]);
    assert.equal(Boolean(r.action),Boolean(r.proposal_ms));
    assert.ok(+r.elapsed_ms>=+r.proposal_ms);
    if(r.reopen_ms)assert.equal(r.mode,'cold');
    if(request.passive)assert.equal(+r.applied,0);
  }
});

test('one applied grant refusal can challenge a later finish once without replaying the input',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const mode of ['enabled','disabled','stale','intervening','again']){
    const notes=[],posts=[],streams=[],cancel=new AbortController();
    const note=(type,data)=>notes.push({type,...data});
    const script=[['key',{key:'d'}],['finish'],['key',{key:'a'}],['finish']];
    if(mode==='again')script[2]=['finish'];
    if(mode==='intervening')script[1]=['key',{key:'a'}];
    const {transport,isActive}=serialTransport(streams,script);
    const actor=reviewedSession('private',note,cancel,transport,4,{
      reviewDenied:mode!=='disabled',matchView:async()=>mode!=='stale',
      checkGrant(input){if(input.key==='d')throw Error('outside_input_grant')}
    });
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
    await actor.connect();
    const jpeg='/9j/AA==';
    const once=()=>decide({actor,runtime,note,signal:cancel.signal,bound:true,observation:{step:posts.length,jpeg},
      step(input){posts.push(input.action);return {type:input.action==='DONE'?'ended':'observation',jpeg}}});
    const first=await once();
    if(first?.type==='observation')await once();
    await actor.finish(jpeg);
    const withheld=notes.filter(e=>e.type==='refused'&&e.status==='verify_after_rejected_input');
    assert.equal(withheld.length,['disabled','intervening'].includes(mode)?0:1);
    assert.equal(streams.length,1);
    assert.equal(isActive(),false);
    assert.deepEqual(posts,mode==='stale'?[]:mode==='enabled'?['PRESS','DONE']:
      mode==='intervening'?['PRESS','PRESS']:['DONE']);
  }
});

test('a last-slot finish challenge can reserve one fenced decision without repeating input',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const {keyDenial}=require('../FlagDive/plugins/computer/x11.cjs');
  for(const mode of ['control','enabled','denied','idle','stale','late','unsettled','lateAck','cancel','ordinary']){
    const notes=[],posts=[],streams=[],cancel=new AbortController();
    const note=(type,data)=>notes.push({type,...data});
    const next=['key',{key:'a'}],rejected=['key',{key:'d'}];
    const script=[null,rejected,['finish'],mode==='denied'?rejected:mode==='idle'?null:next,next];
    if(mode==='ordinary')script.shift();
    const {transport}=serialTransport(streams,script,true,mode==='lateAck'?3:-1);
    let checks=0;
    const actor=reviewedSession('private',note,cancel,transport,4,{
      reviewDenied:true,keyDenial,reserveReview:mode!=='control',
      async matchView(){
        if(++checks===2&&mode==='cancel')cancel.abort();
        return !(mode==='stale'&&checks===2||mode==='late'&&checks===3);
      },
      checkGrant(input){if(input.key==='d')throw Error('outside_input_grant')}
    });
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
    await actor.connect();
    if(mode==='unsettled')actor.receiptFence=()=>()=>false;
    const jpeg='/9j/AA==';
    const run=()=>decide({actor,runtime,note,signal:cancel.signal,bound:true,observation:{step:0,jpeg},
      step(input){posts.push(input);return {type:'observation',jpeg}}});
    if(mode==='cancel')await assert.rejects(run(),{name:'AbortError'});
    else{await run();await actor.finish(jpeg)}
    assert.equal(streams.length,1);
    const grants=streams[0].filter(e=>e.item?.type==='function_call_output')
      .map(e=>JSON.parse(e.item.output)).filter(result=>result.status==='outside_input_grant');
    assert.deepEqual(grants[0],keyDenial);
    assert.equal(notes.find(e=>e.type==='decision.challenge').remaining,mode==='ordinary'?1:0);
    if(mode==='lateAck')assert.ok(notes.some(e=>e.type==='decision.unsettled'));
    assert.ok(notes.filter(e=>e.type==='decision.followup').length<=1);
    assert.deepEqual(posts.map(p=>p.key),['enabled','ordinary'].includes(mode)?['a']:[]);
  }
});

test('one new context may follow cold format errors, only after receipt drain and live checks',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const mode of ['recover','early','quiet','cancel','twice','stale','late','prePost','priorInput',
      'refuse','veto','aborted','drainLost','error','default']){
    const streams=[],notes=[],posts=[],cancel=new AbortController();
    const note=(type,data)=>notes.push({type,...data});
    const broken=['pointer',{point:'private-value'}],fresh=['key',{key:'backspace'}];
    const {transport:make,isActive}=serialTransport(streams,(index,unit)=>{
      if(index)return mode==='twice'?broken:fresh;
      if(mode==='quiet')return;
      if(mode==='priorInput'&&unit===0)return ['key',{key:'down'}];
      if(mode==='early')return unit===0?broken:undefined;
      if(mode==='refuse')return fresh;
      if(unit===3&&mode!=='priorInput')return ['key',{key:'left'}]; // drain only
      return broken;
    });
    const transport=()=>{
      const ws=make();
      if(mode==='drainLost'){
        const emit=ws.emit;
        ws.emit=function(kind,...args){
          if(kind==='message'){
            const e=JSON.parse(args[0]);
            if(e.type==='conversation.item.done'&&e.item.call_id==='unit-2')return true;
          }
          return emit.call(this,kind,...args);
        };
      }
      return ws;
    };
    let reads=0;
    const actor=reviewedSession('task',note,cancel,transport,4,{
      followup:mode==='default'?false:'cold',
      checkGrant(){if(mode==='refuse')throw Error('outside_input_grant')},
      matchView(){
        reads++;
        if(mode==='cancel'&&reads===1||mode==='aborted'&&reads===3)cancel.abort(Error('stop'));
        return reads!==({stale:1,late:2,prePost:3})[mode];
      }
    });
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
    await actor.connect();
    const jpeg='/9j/AA==',fence=actor.receiptFence();
    const once=step=>decide({actor,runtime,note,signal:cancel.signal,bound:true,observation:{step,jpeg},
      step(input){
        if(mode==='veto')return {type:'not_posted'};
        posts.push(input.key);
        if(mode==='error')throw Error('unknown effect');
        return {type:'observation',jpeg,step:step+1};
      }});
    if(['cancel','aborted','drainLost','error'].includes(mode)){
      await assert.rejects(once(0),/stop|unknown effect|connection ended|[Aa]bort/);
      cancel.abort();
    }else{
      if(mode==='priorInput')await once(0);
      await once(mode==='priorInput'?1:0);
      await actor.finish(jpeg);
    }
    assert.equal(isActive(),false);
    const restarted=['recover','early','twice','late','prePost','aborted','veto','error'].includes(mode);
    assert.equal(streams.length,restarted?2:1,mode);
    assert.deepEqual(posts,mode==='priorInput'?['down']:['recover','early','error'].includes(mode)?['backspace']:[],mode);
    if(restarted){
      assert.equal(fence(),null);
      assert.ok(!JSON.stringify(streams[1]).includes('private-value'));
      const old=notes.slice(0,notes.findIndex(e=>e.type==='closed'));
      assert.equal(old.filter(e=>e.type==='tool_call').length,old.filter(e=>e.type==='tool.applied').length);
      assert.deepEqual(streams[1][0].session.tools,streams[0][0].session.tools);
    }
    if(mode==='veto'){
      const receipt=streams[1].find(e=>e.item?.type==='function_call_output').item;
      assert.deepEqual(JSON.parse(receipt.output),{posted:false,status:'operator_veto'});
    }
  }
});

test('disposable X11 capabilities only narrow the actor and never change the default vocabulary',()=>{
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const {restrictTools}=require('../FlagDive/plugins/computer/x11.cjs');
  const {grant,translate}=require('./x11-transfer.cjs');
  const base=toolsFor('bound',{splitPointer:true}),prior=structuredClone(base);
  const reduced=toolsFor('bound',{splitPointer:true,restrictTools});
  assert.deepEqual(reduced.map(t=>t.name),['key','type','wait','finish','fail','click']);
  assert.deepEqual(base,prior);
  assert.deepEqual(toolsFor('bound',{splitPointer:true}),prior);
  for(const key of ['alt+tab','backspace','ctrl+z','ctrl+s','ctrl+a'])
    assert.doesNotThrow(()=>grant(command('key',{key})));
  for(const key of ['ctrl+p','alt+f4','ctrl+v','tab','a'])
    assert.throws(()=>grant(command('key',{key})),/outside_input_grant/);
  assert.throws(()=>grant({action:'TYPING',text:'x'.repeat(65)}),/outside_input_grant/);
  assert.throws(()=>grant({action:'DOUBLE_CLICK'}),/outside_input_grant/);
  assert.deepEqual(translate({action:'CLICK',x:1919,y:1079}),{action:'click',x:1000,y:1000});
});

test('late feedback grants at most one fresh, live-checked decision in the same connection',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const mode of ['idle','malformed','changed','lateChange','cancel','disabled','silent','unknown','noHint']){
    const streams=[],posts=[],notes=[],cancel=new AbortController();
    const note=(type,data)=>notes.push({type,...data});
    const {transport,isActive}=serialTransport(streams,(_,unit)=>{
      if(unit===2&&mode==='malformed')return ['pointer',{point:'1,2'}];
      if(unit===3&&mode!=='silent')return ['key',{key:'tab'}];
      return null;
    },mode!=='noHint');
    let reads=0;
    const actor=reviewedSession('private task',note,cancel,transport,4,{
      followup:mode!=='disabled',matchView(){
        reads++;
        if(mode==='cancel')cancel.abort(Error('cancelled'));
        return mode!=='changed'&&!(mode==='lateChange'&&reads===2);
      }
    });
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
    if(mode==='noHint'){
      await assert.rejects(actor.connect(),/model connection ended/);
      assert.equal(isActive(),false);
      assert.equal(reads,0);
      continue;
    }
    await actor.connect();
    const jpeg='/9j/AA==';
    const once=step=>decide({actor,runtime,note,signal:cancel.signal,bound:true,observation:{step,jpeg},
      step(input){
        posts.push(input.action);
        if(mode==='unknown')throw Error('uncertain');
        return {type:'observation',step:step+1,jpeg};
      }});
    if(mode==='cancel')await assert.rejects(once(0),/cancelled/);
    else if(mode==='unknown'){
      await assert.rejects(once(0),/uncertain/);
      cancel.abort(Error('unknown input outcome'));
      assert.equal(streams[0].some(e=>e.item?.type==='function_call_output'),false);
    }else{
      if(await once(0))assert.equal(await once(1),null);
      await actor.finish(jpeg);
    }
    assert.equal(isActive(),false);
    assert.equal(streams.length,1);
    assert.deepEqual(posts,['idle','malformed','unknown'].includes(mode)?['PRESS']:[]);
    const grants=notes.filter(e=>e.type==='decision.followup');
    assert.equal(grants.length,['cancel','disabled'].includes(mode)?0:1);
    if(mode==='malformed'){
      assert.equal(grants[0].reason,'pointer_requires_kind_and_point');
      assert.equal(notes.filter(e=>e.type==='tool.applied').length,2);
    }
    if(mode==='lateChange')assert.equal(notes.at(-1).type,'closed');
    assert.equal(JSON.stringify(grants).includes('private'),false);
  }
});

test('late typing consumes its own ticket and requires a fresh proposal after focus review',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const mode of ['fresh','silent','changed']){
    const streams=[],posts=[],notes=[],fences=[],cancel=new AbortController();
    const jpeg='/9j/AA==';
    const type=text=>['type',{field:'search',purpose:'search',text}];
    const {transport,isActive}=serialTransport(streams,(index,unit)=>{
      if(index===0&&unit===3)return type('private-first-payload');
      if(index===1&&unit===0)return ['field',{role:'search for a query'}];
      if(index===2&&unit===0&&mode!=='silent')return type('fresh');
    });
    const note=t=>notes.push(t);
    let reads=0;
    const actor=reviewedSession('private task',note,cancel,transport,4,{
      followup:true,matchView:()=>++reads===1||mode!=='changed'
    });
    const bind=actor.receiptFence;
    actor.receiptFence=()=>{const check=bind();fences.push(check);return check};
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
    await actor.connect();
    await decide({actor,runtime,note,signal:cancel.signal,bound:true,observation:{step:0,jpeg},
      step(input){posts.push(input.text);return {type:'observation',step:1,jpeg}}});
    assert.deepEqual(posts,mode==='fresh'?['fresh']:[]);
    assert.equal(fences.length,2);
    assert.equal(fences[0](),null);
    assert.equal(fences[1](),true);
    assert.equal(notes.filter(t=>t==='decision.followup').length,1);
    assert.equal(reads,mode==='silent'?1:2);
    assert.doesNotMatch(JSON.stringify(streams.slice(1)),/private-first-payload/);
    await actor.finish(jpeg);
    assert.equal(isActive(),false);
    assert.equal(streams.length,3);
  }
});

test('the last unit can drain a refusal but cannot be borrowed for another decision',async()=>{
  const {session}=require('../benchmarks/verified.cjs');
  const streams=[],cancel=new AbortController(),jpeg='/9j/AA==';
  const {transport,isActive}=serialTransport(streams,(_,unit)=>
    unit===89?['pointer',{point:'1,2'}]:null);
  const actor=session('private task',()=>{},cancel,transport,4,'bound');
  await actor.connect();
  for(let i=0;i<89;i++)assert.equal(await actor.snapshot(jpeg),null);
  const proposal=await actor.snapshot(jpeg);
  actor.reply(proposal.id,{posted:false,status:'pointer_requires_kind_and_point'});
  assert.equal(actor.opportunity(),undefined);
  const notes=[];
  assert.equal(await decide({actor,signal:cancel.signal,bound:true,observation:{step:7,jpeg},
    note:(type,data)=>notes.push({type,...data}),step:assert.fail}),null);
  assert.deepEqual(notes,[{type:'decision.limit',step:7,attempt:1}]);
  assert.equal(await actor.snapshot(jpeg),null);
  const stats=await actor.finish(jpeg);
  assert.equal(isActive(),false);
  assert.equal(stats.units,91);
  assert.equal(stats.errors,0);
  assert.equal(streams.length,1);
});

test('an unsettled result cannot authorize a fourth proposal',async()=>{
  let attempts=0;
  const receipts=[];
  const actor={snapshot:()=>++attempts===4?{id:'new',name:'key',args:{key:'tab'}}:null,
    matchView:()=>true,opportunity:()=>({reason:'idle.review'}),receiptFence:()=>()=>false,
    reply:(id,facts)=>receipts.push([id,facts])};
  const next=await decide({actor,observation:{step:0,jpeg:'old'},runtime:{dispatch:assert.fail},
    bound:true,note(){},signal:new AbortController().signal,step:assert.fail});
  assert.equal(next,null);
  assert.deepEqual(receipts,[['new',{posted:false,status:'receipt_pending'}]]);
  attempts=0;
  actor.receiptFence=()=>()=>null;
  actor.reply=assert.fail;
  assert.equal(await decide({actor,observation:{step:0,jpeg:'old'},runtime:{dispatch:assert.fail},
    bound:true,note(){},signal:new AbortController().signal,step:assert.fail}),null);
});

test('a changed session during the last live check cannot receive the old call or execute it',async()=>{
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  let attempts=0,reads=0;
  const notes=[];
  const actor={snapshot:()=>++attempts===4?{id:'old',name:'key',args:{key:'tab'}}:null,
    matchView:()=>++reads>0,opportunity:()=>({reason:'idle.review'}),
    receiptFence:()=>()=>reads===1,reply:assert.fail};
  const result=await decide({actor,runtime,observation:{step:0,jpeg:'old'},bound:true,
    note:t=>notes.push(t),signal:new AbortController().signal,step:assert.fail});
  assert.equal(result,null);
  assert.equal(notes.at(-1),'decision.unsettled');
  assert.equal(reads,2);
});

test('outcome inspection gets no action history and makes no desktop proposal',async()=>{
  const {inspectOutcome}=require('../benchmarks/verified.cjs');
  for(const [args,expected] of [
    [{state:'satisfied'},'satisfied'],[{state:'contradicted'},'contradicted'],
    [{state:'uncertain'},'uncertain'],[{state:'true'},'unavailable'],
    [{state:'satisfied',text:'private'},'unavailable'],[{state:['satisfied']},'unavailable'],
    [null,'unavailable']
  ]){
    const streams=[],notes=[];
    const {transport,isActive}=serialTransport(streams,args?[['evidence',args]]:[]);
    const actual=await inspectOutcome('private task','/9j/AA==',transport,4,new AbortController().signal,
      (tag,event)=>notes.push([tag,event]));
    assert.equal(actual,expected);
    assert.equal(isActive(),false);
    const wire=streams[0];
    assert.deepEqual(wire.find(x=>x.type==='session.update').session.tools.map(t=>t.name),['evidence']);
    assert.deepEqual(wire.filter(x=>x.item?.type==='message').map(x=>x.item.content[0].text),['private task']);
    const receipts=wire.filter(x=>x.item?.type==='function_call_output');
    assert.equal(receipts.length,args?1:0);
    for(const r of receipts)assert.deepEqual(JSON.parse(r.item.output),{posted:false,status:'observation_only'});
    assert.equal(JSON.stringify(notes).includes('private'),false);
  }
});

test('the read-only terminal probe accepts one empty finish or fail and never claims execution',async()=>{
  const {inspectFinish}=require('../benchmarks/verified.cjs');
  for(const [batch,expected] of [
    [[['finish']],'finish'],[[['fail']],'fail'],[[['finish',{extra:'x'}]],'unavailable'],
    [[['fail'],['finish']],'unavailable'],[[],'unavailable']
  ]){
    const streams=[];
    const {transport,isActive}=serialTransport(streams,batch.length?[batch]:[]);
    const verdict=await inspectFinish('private task','/9j/AA==',transport,4,new AbortController().signal);
    assert.equal(verdict,expected);
    assert.equal(isActive(),false);
    assert.deepEqual(streams[0][0].session.tools.map(t=>t.name).sort(),['fail','finish']);
    for(const e of streams[0].filter(m=>m.item?.type==='function_call_output'))
      assert.equal(JSON.parse(e.item.output).posted,false);
  }
});

test('goal-free readback omits the request and the audit omits the transcript',async()=>{
  const {inspectValues,toolsFor}=require('../benchmarks/verified.cjs');
  const {mentions}=require('./browser-options.cjs');
  for(const prompt of [undefined,'private goal']){
    const streams=[],logs=[],values='Field A: North, Field B: Stone';
    const {transport,isActive}=serialTransport(streams,[['readback',{values}]]);
    const text=await inspectValues(prompt,'/9j/AA==',transport,4,new AbortController().signal,
      (type,data)=>logs.push({type,data}));
    assert.equal(text,values);
    assert.equal(isActive(),false);
    assert.deepEqual(streams[0][0].session.tools.map(t=>t.name),['readback']);
    assert.equal(JSON.stringify(streams[0]).includes('private goal'),!!prompt);
    assert.doesNotMatch(JSON.stringify(logs),/private goal|North|Stone/);
    assert.doesNotMatch(JSON.stringify(streams[0]),/North|Stone/);
    const opts=['North','Birch','Elm','Stone'];
    const judge=t=>mentions(t,opts,['North','Stone'],['Elm','Birch']);
    assert.deepEqual(judge(text),{returned:true,count:2,selected:true,requested:false});
    assert.deepEqual(judge('Birch Elm'),{returned:true,count:2,selected:false,requested:true});
    assert.equal(judge('North Stone Elm').selected,false);
    assert.equal(judge(undefined).returned,false);
  }
  assert.throws(()=>new (require('../FlagDive/solo/realtime.cjs').Realtime)({
    scope:'verified',screenshotPolicy:'readback',omni:true,quiet:true,transport:()=>{},taskPrompt:'read',tools:toolsFor('bound')
  }),/invalid policy/);
});

test('selection readback accepts only one bounded positive label set and has no action tool',async()=>{
  const {inspectSelection,toolsFor}=require('../benchmarks/verified.cjs');
  const valid=['Private test value','蓝色'];
  const cases=[
    [{labels:valid},valid],[{labels:[]},[]],[{labels:'["Example"]'}],[{labels:null}],
    [{labels:['unchecked','unchecked']}],[{labels:['a',' b']}],[{labels:['x\ny']}],
    [{labels:['']}],[{labels:[false]}],[{labels:['x'.repeat(1025)]}],
    [{labels:Array.from({length:65},(_,i)=>String(i))}],[{labels:valid,action:'extra'}],
    [null],['multiple']
  ];
  for(const [arg,expected] of cases){
    const streams=[],log=[],call=['read_selection',arg];
    const {transport,isActive}=serialTransport(streams,[arg==='multiple'?[call,call]:arg?call:null]);
    const result=await inspectSelection('/9j/AA==',transport,4,new AbortController().signal,
      (type,data)=>log.push({type,data}));
    assert.deepEqual(result,expected);
    assert.equal(isActive(),false);
    assert.equal(streams.length,1);
    const [read]=streams[0][0].session.tools;
    assert.deepEqual(streams[0][0].session.tools.map(t=>t.name),['read_selection']);
    assert.equal(read.parameters.properties.labels.type,'array');
    assert.equal(read.parameters.properties.labels.items.type,'string');
    for(const item of streams[0].map(e=>e.item).filter(i=>i?.type==='function_call_output'))
      assert.equal(JSON.parse(item.output).posted,false);
    assert.doesNotMatch(JSON.stringify([streams,log]),/Private test value|蓝色/);
  }
  const {Realtime}=require('../FlagDive/solo/realtime.cjs');
  for(const [policy,tools] of [['selection','bound'],['bound','selection'],['selection','readback']]){
    assert.throws(()=>new Realtime({scope:'verified',screenshotPolicy:policy,omni:true,quiet:true,
      transport:assert.fail,taskPrompt:'read',tools:toolsFor(tools)}),/invalid policy/);
  }
  await assert.rejects(inspectSelection('/9j/AA==',assert.fail,4,AbortSignal.abort(Error('stopped'))),/stopped/);
});

test('a revoked observation cannot open a new model connection',async()=>{
  const {inspectOutcome}=require('../benchmarks/verified.cjs');
  await assert.rejects(inspectOutcome('private task','/9j/AA==',assert.fail,4,
    AbortSignal.abort(Error('cancelled'))),/cancelled/);
});

test('finish review closes the old stream and waits for a new, separately authorized action',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const variant of ['satisfied','dissent','silence','changed','contradicted','uncertain','stale','takeover','no_call']){
    const streams=[],posts=[],notes=[],cancel=new AbortController();
    const verdict=['stale','takeover'].includes(variant)?'contradicted':
      ['dissent','silence','changed'].includes(variant)?'satisfied':variant;
    const {transport,isActive}=serialTransport(streams,(index,unit)=>{
      if(index===0)return unit===0?['finish']:null;
      if(index===1)return !unit&&variant!=='no_call'?['evidence',{state:verdict}]:null;
      if(verdict==='satisfied')return unit||variant==='silence'?null:[variant==='dissent'?'fail':'finish'];
      // A conflict blocks an early finish but allows a fresh correction.
      return unit===0?['finish']:unit===1?['key',{key:'enter'}]:null;
    });
    const actor=reviewedSession('Check the requested result.',(t,d)=>notes.push([t,d]),cancel,transport,4,{
      reviewOutcome:true,async matchView(){
        if(variant==='takeover')cancel.abort(Error('cancelled'));
        return !['stale','changed'].includes(variant);
      }
    });
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
    await actor.connect();
    const jpeg='/9j/AA==';
    const attempt=()=>decide({actor,runtime,signal:cancel.signal,bound:true,
      observation:{type:'observation',step:0,jpeg},note:(t,d)=>notes.push([t,d]),
      step(input){
        posts.push(input.action);
        return {type:'ended'};
      }});
    if(variant==='takeover')await assert.rejects(attempt(),/cancelled/);
    else{
      await attempt();
      await actor.finish(jpeg);
    }
    assert.equal(isActive(),false);
    const unresolved=['uncertain','no_call'].includes(variant);
    assert.equal(streams.length,unresolved?2:3);
    assert.deepEqual(streams[1].find(e=>e.type==='session.update').session.tools.map(t=>t.name),['evidence']);
    const reply=streams[0].find(e=>e.item?.type==='function_call_output');
    assert.deepEqual(JSON.parse(reply.item.output),{posted:false,status:'review_before_finish'});
    assert.equal(notes.filter(([t])=>t==='outcome.read').length,1);
    if(verdict==='satisfied'){
      assert.deepEqual(streams[2].find(e=>e.type==='session.update').session.tools.map(t=>t.name),['finish','fail']);
      assert.deepEqual(streams[2].filter(e=>e.item?.type==='message').map(e=>e.item.content[0].text),
        ['Check the requested result.']);
    }
    assert.deepEqual(posts,({satisfied:['DONE'],dissent:['FAIL'],contradicted:['PRESS']})[variant]??[]);
  }
});

test('Pi withholds an isolated finish once, preserving the single posted click and delayed-effect checks',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  for(const [options,delayed] of [[undefined,false],[{reviewEffects:true},false],[{reviewEffects:true},true]]){
    const challenge=options?.reviewEffects&&!delayed;
    const streams=[],notes=[],steps=[],cancel=new AbortController();
    const {transport}=serialTransport(streams,[['pointer',{kind:'click',point:'15,50'}],
      ['wait'],['wait'],['finish'],['finish']]);
    const actor=reviewedSession('Inspect.',t=>notes.push(t),cancel,transport,4,options);
    const initial='/9j/AA==';
    let observation={type:'observation',jpeg:initial,step:0};
    await actor.connect();
    while(observation?.type==='observation'&&steps.length<5){
      observation=await decide({actor,runtime,bound:true,signal:cancel.signal,observation,note(){},
        step:async input=>{
          steps.push(input.action);
          if(input.action==='DONE')return {type:'ended'};
          return {type:'observation',jpeg:delayed&&steps.length===3?'/9j/AQ==':initial,step:steps.length};
        }});
    }
    assert.equal((await actor.finish(initial)).errors,0);
    assert.deepEqual(steps,['CLICK','WAIT','WAIT','DONE']);
    assert.equal(notes.filter(k=>k==='finish.review').length,challenge?1:0);
    assert.equal(notes.filter(k=>k==='wait.review').length,challenge?1:0);
    const results=streams[0].filter(e=>e.item?.call_id).map(e=>JSON.parse(e.item.output));
    assert.equal(results[2].review,challenge?'check_goal':undefined);
    if(challenge)assert.deepEqual(results[3],{posted:false,status:'verify_unchanged_pointer_effect'});
  }
});

test('only a single explicit abstention can defer one new focus review on unchanged pixels',async()=>{
  const {WriteFence,inspectField}=require('../benchmarks/verified.cjs');
  const frame='/9j/AA==',signal=new AbortController().signal;
  for(const [call,expected] of [[['field',{role:'none'}],'none'],[['field',{role:'none if unclear'}],'none'],
    [['field',{role:'private'}],'unavailable'],[['field',{role:'file',extra:'error'}],'unavailable'],
    [null,'unavailable'],[[['field',{role:'none'}],['field',{role:'none'}]],'unavailable']]){
    const {transport}=serialTransport([],[call]);
    assert.equal(await inspectField(frame,transport,4,signal),expected);
  }
  for(const [role,action,changed,image,unused] of [
    ['none','WAIT',false,frame,true],['none','WAIT',true,frame,false],['none','WAIT',false,'other',false],
    ['none','CLICK',false,frame,false],['none','PRESS',false,frame,false],
    ['unavailable','WAIT',false,frame,false],['content','WAIT',false,frame,false]]){
    const fence=new WriteFence();
    fence.remember(frame,role);
    fence.record({action},changed);
    assert.equal(fence.defer(image),unused);
    assert.equal(fence.defer(frame),false);
  }
});

test('a passive handoff never grants typing or reuses a withheld payload',async()=>{
  const {WriteFence,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  const signal=new AbortController().signal,writes=new WriteFence(),replies=[],posts=[];
  const queue=['first','wait','second','third','fresh'];
  let inspected=0,observation={type:'observation',step:0,jpeg:'view'};
  const actor={
    snapshot(){
      const text=queue.shift();
      return text==='wait'?{id:text,name:text,args:{}}:
        {id:text,name:'type',args:{field:'content',purpose:'content',text}};
    },
    inspect:()=>++inspected===1?'none':'content',
    reply(id,r){replies.push([id,r.status]);return true}
  };
  for(let i=0;i<2;i++)observation=await decide({actor,runtime,signal,observation,bound:true,writes,note(){},
    step(input){posts.push(input);return {...observation,step:observation.step+1}}});
  assert.equal(inspected,2);
  assert.deepEqual(replies,[['first','review_before_typing'],['wait','screen_unchanged'],
    ['second','focus_unclear_refocus'],['third','review_before_typing'],['fresh','field_pending']]);
  assert.deepEqual(posts,[{action:'WAIT'},{action:'TYPING',text:'fresh'}]);
});

test('isolated edits without a fixture name post once and keep keyboard timing opt-in',async()=>{
  const {trial}=require('./browser-options.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const fixture of [undefined,'keyboard-alt']){
    const posts=[],row={fixture,slices:4,limit:1,audit:'none'};
    const {transport}=serialTransport([],[['key',{key:'left'}]]);
    await trial(null,'Navigate.',{},createRuntime,row,undefined,{
      transport,image:(_,step)=>({type:'observation',step,jpeg:'/9j/AA=='}),
      post:(_,input)=>posts.push(input)
    });
    assert.deepEqual(posts,[{action:'PRESS',key:'left'}]);
    assert.equal(row.postTimes?.length,fixture?1:undefined);
  }
});

test('an isolated editing driver checks the current writer view without a page handle',async()=>{
  const {checkTyping}=require('./browser-options.cjs');
  const observation={jpeg:'original',step:7};
  for(const jpeg of ['original','changed']){
    const result=await checkTyping(null,observation,async(page,step)=>{
      assert.equal(page,null);
      assert.equal(step,observation.step);
      return {jpeg,step};
    });
    assert.deepEqual(result,jpeg==='original'?undefined:{type:'withheld',step:7,status:'scene_changed'});
  }
});

test('only an explicit operator verdict can withhold typing without recording a write',async()=>{
  const {WriteFence,toolsFor,typingCheck}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  const verdict={type:'typing.checked',step:3,same:true};
  assert.equal(typingCheck(verdict,3),undefined);
  for(const bad of [undefined,{...verdict,same:1},{...verdict,type:'match'},{...verdict,step:4}])
    assert.throws(()=>typingCheck(bad,3),/Unknown typing outcome/);
  for(const same of [false,null,'unknown']){
    const writes=new WriteFence(),answers=[];
    let attempts=0,submitted=0;
    const actor={snapshot:()=>({id:String(++attempts),name:'type',args:{text:'marker',field:'value',purpose:'value'}}),
      inspect:()=> 'value',reply(id,r){answers.push(r);return true},record:assert.fail};
    const run=()=>decide({actor,runtime,bound:true,writes,signal:new AbortController().signal,
      observation:{step:3,jpeg:'view'},note(){},step(){submitted++;return typingCheck({...verdict,same},3)}});
    if(same==='unknown'){
      await assert.rejects(run,/Unknown typing outcome/);
      assert.equal(answers.length,1);
    }else{
      assert.equal((await run()).type,'withheld');
      assert.deepEqual(answers[1],{posted:false,status:same===false?'scene_changed':'view_limit'});
    }
    assert.equal(submitted,1);
    assert.equal(attempts,2);
    assert.deepEqual(writes.recent,[]);
  }
});

if(process.env.FD_FOCUS_PLAYWRIGHT)test('writer-side view comparison in isolated Chromium with scripted proposals',async t=>{
  const {chromium}=require(process.env.FD_FOCUS_PLAYWRIGHT);
  const {image,post,checkTyping}=require('./browser-options.cjs');
  const {reviewedSession,toolsFor,WriteFence}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const browser=await chromium.launch();
  const totals={},durations=[],initials=new Map();
  try{
    for(let i=0;i<20;i++)for(const mode of ['stable','switch','unrelated','invisible']){
      for(const guarded of [Boolean(i%2),!Boolean(i%2)]){
        const page=await browser.newPage({viewport:{width:1920,height:1080},offline:true});
        try{
          await page.setContent('<style>body{margin:'+(45+i*13)+'px}input{font:32px sans-serif;'+
            'caret-color:transparent;width:440px;margin:22px}input:focus{outline:'+
            (mode==='invisible'?'none':'6px solid #3456cd')+'}</style>'+
            '<input placeholder="First"><input placeholder="Second"><p id="badge">Ready</p>');
          await page.keyboard.press('Tab');
          const obs=await image(page,0),key=i+'-'+mode;
          if(!initials.has(key))initials.set(key,obs.jpeg);
          else{assert.equal(obs.jpeg,initials.get(key));initials.delete(key)}
          const streams=[],cancel=new AbortController(),writes=new WriteFence();
          const {transport}=serialTransport(streams,(connection,unit)=>unit?null:
            connection===1?['field',{role:'content'}]:['type',{field:'content',purpose:'content',
              text:connection?'current':'discarded'}]);
          const actor=reviewedSession('Private fixture',()=>{},cancel,transport,4);
          const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
          await actor.connect();
          const next=await decide({actor,runtime,bound:true,writes,signal:cancel.signal,
            observation:obs,note(){},step:async input=>{
              // Fixture disturbance between independent review and commit.
              if(['switch','invisible'].includes(mode))await page.keyboard.press('Tab');
              if(mode==='unrelated')await page.evaluate(()=>{document.querySelector('p').textContent='Updated'});
              if(guarded){
                const start=performance.now(),held=await checkTyping(page,obs);
                durations.push(performance.now()-start);
                if(held)return held;
              }
              await post(page,input);
              return image(page,1);
            }});
          assert.equal((await actor.finish(next.jpeg??obs.jpeg)).errors,0);
          // Only the independent judge inspects controls, after the actor closes.
          const values=await page.evaluate(()=>[...document.querySelectorAll('input')].map(e=>e.value));
          const outcome=values[0]==='current'?'correct':values[1]==='current'?'wrong':'empty';
          const held=next.type==='withheld';
          assert.deepEqual(values,held?['','']:outcome==='correct'?['current','']:['','current']);
          assert.equal(held,guarded&&['switch','unrelated'].includes(mode));
          assert.equal(writes.recent.length,held?0:1);
          const result=mode+' '+(guarded?'checked':'reference')+' '+outcome;
          totals[result]=(totals[result]??0)+1;
        }finally{await page.close()}
      }
    }
  }finally{await browser.close()}
  assert.equal(initials.size,0);
  durations.sort((a,b)=>a-b);
  t.diagnostic(JSON.stringify({totals,checks:durations.length,p50:durations[39],p95:durations[75]}));
});

test('serial review drains the first call, hides task and payload and requires a fresh proposal',async()=>{
  const {reviewedSession}=require('../benchmarks/verified.cjs');
  const streams=[],notes=[];
  const {transport,isActive}=serialTransport(streams);
  const actor=reviewedSession('private goal',t=>notes.push(t),new AbortController(),transport,4);
  const image='/9j/AA==';
  await actor.connect();
  actor.record({action:'TYPING',text:'private marker'});
  actor.record({action:'HOTKEY',keys:['ctrl','g']});
  const first=await actor.snapshot(image);
  actor.reply(first.id,{posted:false,status:'review_before_typing'});
  assert.equal(await actor.inspect(image),'search');
  assert.throws(()=>actor.check({action:'HOTKEY',keys:['ctrl','g']}),/already_sent/);
  actor.check({action:'HOTKEY',keys:['ctrl','f']});
  actor.record({action:'CLICK'});
  actor.check({action:'HOTKEY',keys:['ctrl','g']});
  assert.equal(await actor.snapshot(image),null);
  assert.equal(await actor.snapshot(image),null);
  await actor.finish(image);
  assert.equal(isActive(),false);
  assert.equal(streams.length,3);
  assert.equal(notes.filter(t=>t==='idle.review').length,1);
  assert.equal(notes.filter(t=>t==='tool.applied').length,1);
  assert.equal(notes.filter(t=>t==='inspect.tool.applied').length,1);
  assert.doesNotMatch(JSON.stringify(streams[1]),/private goal|private marker/);
  assert.doesNotMatch(JSON.stringify(streams[2]),/private marker/);
  assert.match(JSON.stringify(streams[2]),/focus estimate: search/);
  // Prove client send order only. This cannot prove model retention.
  const resumed=streams[2];
  const beforeFrame=resumed.slice(0,resumed.findIndex(e=>e.type==='sglang.input_image.append'));
  const messages=beforeFrame.filter(e=>e.item?.type==='message').map(e=>e.item);
  assert.deepEqual(messages.map(m=>m.role),['user','system']);
  assert.equal(messages[0].content[0].text,'private goal');
  assert.match(messages[1].content[0].text,/focus estimate: search/);
  assert.equal(resumed.filter(e=>e.item?.role==='user').length,1);
});

test('a pending field role still needs a live view and a fresh decision, never a saved text payload',async()=>{
  const {reviewedSession}=require('../benchmarks/verified.cjs');
  for(const [purpose,same] of [['search',true],['file',true],['content',false],['private draft',true]]){
    const streams=[],notes=[],cancel=new AbortController();
    const {transport}=serialTransport(streams);
    const actor=reviewedSession('goal',(t,d)=>notes.push([t,d]),cancel,transport,4,
      {resumeField:true,matchView:async()=>same});
    const jpeg='/9j/AA==';
    await actor.connect();
    const first=await actor.snapshot(jpeg);
    actor.reply(first.id,{posted:false,status:'review_before_typing'});
    const focus=await actor.inspect(jpeg,purpose);
    if(!same){
      assert.equal(focus,null);
      assert.equal(streams.length,2);
    }else{
      assert.equal(focus,'search');
      assert.equal(await actor.snapshot(jpeg),null);
      const context=streams[2].find(e=>e.item?.role==='system').item.content[0].text;
      assert.equal(context.includes('Pending intent: type into '+purpose),purpose!=='private draft');
      assert.doesNotMatch(JSON.stringify(streams[2]),/private marker|private draft/);
    }
    assert.equal(notes.filter(([t])=>t==='field.resume').length,Number(purpose!=='private draft'));
    assert.equal((await actor.finish(jpeg)).errors,0);
  }
});

test('focus diagnostics separate abstention from ambiguous replies without retaining free text',async()=>{
  const {inspectField}=require('../benchmarks/verified.cjs');
  const field=role=>['field',{role}];
  for(const [proposal,calls,valid,expected] of [
    [undefined,0,false,'unavailable'],[field('content'),1,true,'content'],[field('none'),1,true,'none'],
    [field('private text'),1,false,'unavailable'],[[field('file'),field('content')],2,true,'unavailable']
  ]){
    const {transport}=serialTransport([],(_index,unit)=>!unit&&proposal);
    const samples=[];
    const role=await inspectField('/9j/AA==',transport,4,new AbortController().signal,
      (t,d)=>{if(t==='focus.sample')samples.push(d)});
    assert.equal(role,expected);
    assert.deepEqual(samples,[{calls,valid}]);
  }
});

test('a matched field narrows a fresh decision for one step, then drains before restoring controls',async()=>{
  const {reviewedSession,toolsFor,WriteFence}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const edit=text=>['type',{field:'content',purpose:'content',text}];
  for(const scenario of ['edit','wait','stale','cancel','conflict','expired','mismatch']){
    const cancel=new AbortController(),streams=[],checks=[],posts=[],events=[];
    const role=scenario==='conflict'?'address':'content';
    const {transport}=serialTransport(streams,(index,unit)=>unit?undefined:[
      edit('rejected draft'),['field',{role}],
      scenario==='wait'?['wait']:scenario==='mismatch'?['type',{field:'search',purpose:'search',text:'wrong'}]:edit('new proposal'),
      ['key',{key:'tab'}]
    ][index]);
    const note=(type,data)=>events.push([type,data]);
    const options={scopeField:true,restrictTools:tools=>tools.filter(t=>t.name!=='fail'),
      async matchView(jpeg){
        checks.push(jpeg);
        if(scenario==='cancel'&&checks.length===2)cancel.abort();
        return !(scenario==='stale'&&checks.length===2||scenario==='expired'&&checks.length===3);
      }};
    const actor=reviewedSession('goal',note,cancel,transport,4,options);
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',options)}],note});
    const before='/9j/AA==',after='/9j/AQ==',writes=new WriteFence();
    const run=observation=>decide({actor,runtime,signal:cancel.signal,observation,note,bound:true,writes,
      async step(input){
        posts.push(input);
        return {type:'observation',step:posts.length,jpeg:after};
      }});
    const names=i=>streams[i].find(e=>e.type==='session.update').session.tools.map(t=>t.name);
    await actor.connect();
    const first=run({step:0,jpeg:before});
    if(scenario==='cancel'){
      await assert.rejects(first,/abort/i);
      assert.equal(posts.length,0);
      continue;
    }
    const next=await first;
    assert.doesNotMatch(JSON.stringify(streams.slice(1)),/rejected draft/);
    if(scenario==='conflict'){
      assert.deepEqual(names(2),names(0));
      assert.equal(posts.length,0);
    }else{
      assert.deepEqual(names(2),['type','wait']);
      if(['stale','mismatch'].includes(scenario)){
        assert.equal(next,null);
        assert.equal(posts.length,0);
      }else{
        assert.deepEqual(posts,[scenario==='wait'?{action:'WAIT'}:{action:'TYPING',text:'new proposal'}]);
        assert.deepEqual(checks,[before,before]);
        if(scenario==='expired'){
          assert.equal(await run(next),null);
          assert.equal(actor.atLimit(),true);
          assert.equal(events.filter(([type])=>type==='field.stale').length,1);
          assert.equal(streams.length,3);
          assert.equal(posts.length,1);
        }else{
          assert.equal((await run(next)).step,2);
          assert.deepEqual(checks,[before,before,after]);
          assert.deepEqual(names(3),names(0));
          assert.equal(posts[1].action,'PRESS');
          assert.equal(events.filter(([type])=>type==='field.restored').length,1);
          assert.doesNotMatch(JSON.stringify(streams[3]),/new proposal|rejected draft/);
        }
      }
    }
    assert.equal((await actor.finish(after)).errors,0);
  }
});

test('ending a scoped session fences pending and in-flight restoration',async()=>{
  const {reviewedSession}=require('../benchmarks/verified.cjs');
  const jpeg='/9j/AA==';
  for(const during of [false,true]){
    const streams=[],cancel=new AbortController(),checking=Promise.withResolvers(),resume=Promise.withResolvers();
    const {transport}=serialTransport(streams,(i,u)=>u?undefined:i===0?
      ['type',{purpose:'search',field:'search',text:'unsubmitted'}]:i===1?['field',{role:'search'}]:['wait']);
    let checks=0;
    const actor=reviewedSession('goal',()=>{},cancel,transport,4,{scopeField:true,
      async matchView(){
        if(++checks===1)return true;
        checking.resolve();
        return resume.promise;
      }});
    await actor.connect();
    const first=await actor.snapshot(jpeg);
    actor.reply(first.id,{posted:false,status:'review_before_typing'});
    assert.equal(await actor.inspect(jpeg,'search'),'search');
    const wait=await actor.snapshot(jpeg);
    assert.equal(wait.name,'wait');
    actor.record({action:'WAIT'});
    assert.equal(actor.reply(wait.id,{action:'wait',posted:true,status:'screen_unchanged'}),true);
    const next=during?actor.snapshot(jpeg):null;
    if(during){
      await checking.promise;
      assert.throws(()=>actor.snapshot(jpeg),/restoration in progress/);
    }
    await actor.finish(jpeg);
    resume.resolve(true);
    if(during)assert.equal(await next,null);
    assert.throws(()=>actor.snapshot(jpeg),/closing/);
    assert.equal(streams.length,3);
    cancel.abort();
  }
});

test('handoff facts are bounded, step-checked and independent of action payloads',()=>{
  const {StepHistory}=require('../FlagDive/plugins/computer/step-history.cjs');
  const h=new StepHistory();
  h.confirmed('TYPING',{step:1,changed:true,purpose:'content',text:'private draft'});
  h.result({posted:false,status:'private error'});
  h.result({posted:true});
  h.result({status:'posting_unknown'});
  for(let i=2;i<=10;i++)h.confirmed(i%2?'CLICK':'WAIT',{step:i,changed:true,purpose:'private'});
  for(const step of [9,10,12,null,NaN])assert.throws(()=>h.confirmed('TYPING',{step,changed:true}));
  assert.throws(()=>h.confirmed('PRESS',{step:11}));
  assert.deepEqual(h.counts(),{inputs:5,changed:5,waits:5,declined:1,typed:1,lastWriteStep:1});
  assert.equal(h.accepts('private'),false);
  assert.match(h.describe(),/last at step 1 for content/);
  assert.doesNotMatch(h.describe(),/private/);
  assert.ok(h.describe().length<320);
  assert.equal(JSON.stringify(h),'{}');
  assert.equal(new StepHistory().counts().inputs,0);
});

test('an idle frame or ineffective input cannot redirect a pending write',()=>{
  const {StepHistory}=require('../FlagDive/plugins/computer/step-history.cjs');
  const h=new StepHistory();
  assert.ok(h.accepts('content'));
  for(const [step,action] of ['WAIT','MOVE_TO','CLICK'].entries()){
    h.confirmed(action,{step:step+1,changed:action!=='CLICK'});
    assert.equal(h.accepts('search'),false);
  }
  h.confirmed('PRESS',{step:4,changed:true});
  assert.equal(h.accepts('search'),true);
  h.confirmed('TYPING',{step:5,changed:false,purpose:'search'});
  assert.equal(h.accepts('content'),true);
});

// A scripted actor tries to redirect an edit to a search field after the
// blind observer reports a mismatch. A fresh Tab and new proposal follow.
function redirectScript(text,final=text){
  const payload=(role,value)=>['type',{field:role,purpose:role,text:value}];
  return (index,unit)=>{
    if(index===0&&unit===0)return [payload('content',text),['key',{key:'enter'}]];
    if(index===1&&unit===0)return ['field',{role:'search for a query'}];
    if(index===2&&unit===0)return payload('search',text);
    if(index===2&&unit===1)return ['key',{key:'tab'}];
    if(index===2&&unit===2)return payload('content',text);
    if(index===3&&unit===0)return ['field',{role:'content for a document'}];
    if(index===4&&unit===0)return payload('content',final);
  };
}

test('a focus handoff retains earlier sends but never grants a new destination or replays typing',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const history of [false,true]){
    const streams=[],notes=[],posted=[],cancel=new AbortController();
    const {transport,isActive}=serialTransport(streams,redirectScript('sensitive draft','new draft'));
    const note=(t,d)=>notes.push([t,d]);
    const actor=reviewedSession('private request',note,cancel,transport,4,{stepHistory:history});
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
    const jpeg='/9j/AA==';
    await actor.connect();
    for(let step=1;step<=7;step++){
      const action=step===1?'TYPING':'WAIT';
      actor.record({action,text:'old payload'});
      actor.history?.confirmed(action,{step,changed:step===1,purpose:'value'});
    }
    let observation={type:'observation',step:7,jpeg};
    const run=()=>decide({actor,runtime,note,signal:cancel.signal,bound:true,observation,step(input){
      posted.push(input);
      return {type:'observation',step:observation.step+1,jpeg:'/9j/AQ=='};
    }});
    observation=await run();
    if(history)observation=await run();
    await actor.finish(observation.jpeg);
    assert.equal(isActive(),false);
    const text=JSON.stringify(streams[2].filter(e=>e.item?.role==='system'));
    assert.doesNotMatch(text,/old payload|sensitive draft|private request/);
    assert.doesNotMatch(JSON.stringify(streams[1]),/sensitive draft|old payload|private request|last at step/);
    if(history){
      assert.match(text,/last at step 1 for value/);
      assert.match(text,/2 proposals were declined/);
      assert.match(text,/withheld request was for content/);
      assert.deepEqual(posted,[{action:'PRESS',key:'tab'},{action:'TYPING',text:'new draft'}]);
      assert.equal(notes.filter(([k])=>k==='focus.intent_changed').length,1);
      assert.deepEqual(notes.filter(([k])=>k==='focus.handoff').map(([,d])=>[d.inputs,d.declined]),[[1,2],[2,4]]);
    }else{
      assert.doesNotMatch(text,/last at step/);
      assert.deepEqual(posted,[{action:'TYPING',text:'sensitive draft'}]);
    }
  }
});

test('step history is bound to an explicit reviewed profile and actor fingerprint',()=>{
  const read=(policy,history)=>require('node:child_process').spawnSync(process.execPath,
    [require.resolve('../benchmarks/verified.cjs'),'--profile','4'],{encoding:'utf8',env:{
      ...process.env,FD_OSWORLD_POLICY:policy,FD_OSWORLD_STEP_HISTORY:history}});
  const on=JSON.parse(read('bound','1').stdout),off=JSON.parse(read('bound','0').stdout);
  assert.equal(on.stepHistory,true);
  assert.equal(off.stepHistory,false);
  assert.notEqual(on.actorHash,off.actorHash);
  assert.notEqual(read('bound','yes').status,0);
  assert.notEqual(read('baseline','1').status,0);
});

if(process.env.FD_HISTORY_PLAYWRIGHT)test('offline Chromium focus handoff with scripted proposals',async t=>{
  const {chromium}=require(process.env.FD_HISTORY_PLAYWRIGHT);
  const {image,post}=require('./browser-options.cjs');
  const {reviewedSession,toolsFor,WriteFence}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const browser=await chromium.launch({headless:true});
  t.after(()=>browser.close());
  for(let pair=0;pair<20;pair++){
    const text=require('node:crypto').randomBytes(10).toString('hex');
    let initial;
    for(const stepHistory of [!!(pair%2),!(pair%2)]){
      const page=await browser.newPage({viewport:{width:1920,height:1080},offline:true});
      const cancel=new AbortController(),note=()=>{};
      try{
        await page.setContent('<style>body{margin:'+(10+pair*13)+'px}</style><input type=search><textarea></textarea>');
        await page.focus('input');
        let observation=await image(page,0);
        initial??=observation.jpeg;
        assert.ok(initial===observation.jpeg,'unmatched starting pixels');
        const {transport}=serialTransport([],redirectScript(text));
        const actor=reviewedSession('Edit the document.',note,cancel,transport,4,{stepHistory});
        const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
        const writes=new WriteFence();
        await actor.connect();
        let writesSent=0;
        for(let i=0;i<2&&!writesSent;i++){
          observation=await decide({actor,runtime,note,signal:cancel.signal,bound:true,observation,writes,
            async step(input){
              await post(page,input);
              if(input.action==='TYPING')writesSent++;
              return image(page,observation.step+1);
            }});
          assert.ok(observation);
        }
        await actor.finish(observation.jpeg);
        assert.equal(writesSent,1);
        assert.equal(await page.inputValue('input'),stepHistory?'':text);
        assert.equal(await page.inputValue('textarea'),stepHistory?text:'');
      }finally{cancel.abort();await page.close()}
    }
  }
});

test('a cached focus conflict cannot turn a refused write into a search',async()=>{
  const {toolsFor,WriteFence}=require('../benchmarks/verified.cjs');
  const {StepHistory}=require('../FlagDive/plugins/computer/step-history.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  const writes=new WriteFence(),replies=[];
  writes.remember('screen','search');
  let seq=0;
  const actor={history:new StepHistory(),snapshot(){
    const purpose=seq++?'search':'content';
    return {id:String(seq),name:'type',args:{purpose,field:purpose,text:'private'}};
  },reply:(_,r)=>replies.push(r.status),inspect:()=>assert.fail('no new destination')};
  const result=await decide({actor,runtime,writes,signal:new AbortController().signal,bound:true,
    observation:{jpeg:'screen',step:0},note(){},step:()=>assert.fail('no side effects')});
  assert.equal(result,null);
  assert.deepEqual(replies,Array(3).fill('field_mismatch_refocus'));
});

test('screenshot sessions stop before sending task or media if text input is not granted',async()=>{
  const {reviewedSession}=require('../benchmarks/verified.cjs');
  const streams=[],cancel=new AbortController();
  const {transport}=serialTransport(streams,[],false);
  const actor=reviewedSession('private goal',()=>{},cancel,transport,4);
  await assert.rejects(actor.connect(),/model connection ended/);
  assert.ok(cancel.signal.aborted);
  assert.deepEqual(streams[0].map(e=>e.type),['session.update']);
  assert.doesNotMatch(JSON.stringify(streams[0]),/private goal/);
});

test('unproductive shortcuts on recurring scenes survive waits but leave new targets and edits available',()=>{
  const {ShortcutGuard}=require('../FlagDive/plugins/computer/live-input.cjs');
  const guard=new ShortcutGuard();
  const key={action:'HOTKEY',keys:['alt','w']};
  guard.record(key,'first',false);
  guard.record({action:'WAIT'},'first',true);
  guard.check(key,'second');
  guard.record(key,'second',false);
  guard.record({action:'WAIT'},'second',true);
  assert.throws(()=>guard.check(key,'first'),/repeated_without_change/);
  assert.throws(()=>guard.check(key,'second'),/repeated_without_change/);
  guard.check(key,'third');
  guard.check({action:'HOTKEY',keys:['alt','r']},'first');
  guard.record(key,'third',true);
  guard.check(key,'first');
  guard.record(key,'first',false);
  guard.record(key,'first',false);
  guard.record({action:'TYPING',text:'private'},'first',false);
  guard.check(key,'first');
  assert.equal(JSON.stringify(guard).includes('private'),false);
});

test('malformed pointer feedback names only the available argument form',async()=>{
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  for(const splitPointer of [true,false])for(const descriptive of [true,false]){
    const locate=descriptive?assert.fail:null;
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound',{splitPointer,locate})}]});
    const name=splitPointer?'click':'pointer';
    const wrong=descriptive?{point:'10,80'}:{target:'private text'};
    const queue=[wrong,{...wrong,kind:'click'},wrong],replies=[];
    const actor={snapshot:()=>({name,args:queue.shift(),id:String(queue.length)}),locate,
      reply:(_,data)=>replies.push(data)};
    await decide({actor,runtime,signal:new AbortController().signal,
      observation:{step:0,jpeg:'image'},note(){},bound:true,step:assert.fail});
    const missing=descriptive?'pointer_requires_kind_and_target':'pointer_requires_kind_and_point';
    const position=descriptive?'describe_one_visible_target':'use_one_normalized_x_y_point';
    assert.deepEqual(replies.map(r=>r.status),[splitPointer?position:missing,position,splitPointer?position:missing]);
    assert.ok(replies.every(r=>r.posted===false));
    assert.doesNotMatch(JSON.stringify(replies),/10,80|private/);
  }
});

test('incomplete shortcuts and mouse requests receive distinct non-executing feedback',async()=>{
  const {toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  const requests=[['pointer',{point:'10,80'}],['key',{key:'ctrl'}],['key',{key:'private request'}]];
  const replies=[];
  const actor={snapshot:()=>{
    const [name,args]=requests.shift();
    return {name,args,id:'p'+requests.length};
  },reply:(_,data)=>replies.push(data)};
  const next=await decide({actor,runtime,signal:new AbortController().signal,observation:{step:0,jpeg:'image'},
    step:()=>assert.fail('no implicit click or key'),note(){},bound:true});
  assert.equal(next,null);
  assert.deepEqual(replies.map(r=>r.status),['pointer_requires_kind_and_point',
    'modifier_only_send_complete_shortcut_in_one_key_call','unsupported_key_choose_another_control']);
  assert.equal(JSON.stringify(replies).includes('private request'),false);
});

test('an identical scene can veto a wrong destination but never authorizes typing',async()=>{
  const {toolsFor,WriteFence}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  const observation={step:1,jpeg:'private screen'},writes=new WriteFence(),replies=[],posts=[];
  let reads=0,n=0;
  const args={field:'file',purpose:'file',text:'test value'};
  const actor={snapshot:()=>({id:String(++n),name:'type',args}),
    inspect:async()=>{reads++;return 'file'},reply:(_,r)=>replies.push(r.status)};
  const run=()=>decide({actor,runtime,signal:new AbortController().signal,observation,note(){},bound:true,writes,
    step:input=>{posts.push(input);return {type:'observation',step:2,jpeg:'new'}}});
  writes.remember(observation.jpeg,'search');
  assert.equal(await run(),null);
  assert.equal(reads,0);
  assert.equal(posts.length,0);
  assert.equal(writes.veto('different image','file'),false);
  assert.equal(JSON.stringify([...writes.conflicts]).includes('private screen'),false);
  for(let i=0;i<4;i++)writes.remember('other image '+i,'search');
  assert.equal(writes.veto(observation.jpeg,'file'),false);
  writes.remember(observation.jpeg,'file');
  assert.equal((await run()).step,2);
  assert.equal(reads,1);
  assert.deepEqual(replies.slice(-2),['review_before_typing','field_pending']);
  assert.deepEqual(posts,[{action:'TYPING',text:args.text}]);
});

test('All writable roles receive identical post-typing feedback with no next action',async()=>{
  const {toolsFor,WriteFence}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
  let n=0;
  for(const role of ['file','search','value','address','content']){
    const replies=[],posts=[];
    const args={field:role,purpose:role,text:'item'};
    const actor={snapshot:()=>({id:String(++n),name:'type',args}),
      inspect:async()=>role,reply:(_,r)=>replies.push(r)};
    await decide({actor,runtime,signal:new AbortController().signal,observation:{step:1,jpeg:'screen'},
      note(){},bound:true,writes:new WriteFence(),
      step:input=>{posts.push(input);return {type:'observation',step:2,jpeg:'new'}}});
    assert.deepEqual(replies.at(-1),{action:'type',posted:true,status:'field_pending'});
    assert.deepEqual(posts,[{action:'TYPING',text:'item'}]);
  }
});

test('The actor fingerprint binds the screenshot policy independent of the task',()=>{
  const {fingerprint}=require('../benchmarks/verified.cjs');
  assert.match(fingerprint('bound'),/^[a-f0-9]{64}$/);
  assert.equal(fingerprint('bound'),fingerprint('bound'));
  assert.notEqual(fingerprint('bound'),fingerprint('focus'));
});

test('wait arbitration freezes the receipt fence before the first proposal and forgets stale turns',()=>{
  const {WaitTurn}=require('../FlagDive/plugins/computer/wait-turn.cjs');
  for(const mode of ['ok','late','noTailAck','noResult','malformed','terminal','noCall','otherScreen','unknown','notDenied']){
    const turn=new WaitTurn();
    const offer=(id,name)=>turn.observe('tool_call',{id,name});
    offer('a','wait');
    offer('b','key');
    assert.equal(turn.end('screen').repeat,false);
    if(mode!=='noResult')turn.observe('tool_result',{id:'a',result:{posted:true,action:'wait',
      status:mode==='unknown'?'stepped':'screen_unchanged'}});
    if(mode!=='notDenied')turn.observe('tool_result',{id:'b',result:{posted:false,status:'one_action_per_step'}});
    turn.observe('tool.applied',{id:'a'});
    if(!['late','noTailAck'].includes(mode))turn.observe('tool.applied',{id:'b'});
    if(mode==='noCall')turn.end('screen');
    offer('c','wait');
    if(mode==='late')turn.observe('tool.applied',{id:'b'});
    if(mode==='malformed')turn.observe('argument.rejected',{id:'x'});
    if(mode==='terminal')offer('y','finish');
    offer('d','pointer');
    const verdict=turn.end(mode==='otherScreen'?'other':'screen');
    assert.equal(verdict.repeat,mode==='ok',mode);
    assert.equal(verdict.late,['late','noTailAck'].includes(mode));
  }
});

test('only adjacent, confirmed mixed waits require a new decision within the existing budget',async()=>{
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const batch=[['wait'],['key',{key:'a'}]],fresh=['key',{key:'b'}];
  for(const mode of ['fresh','solo','normal','off','changed','staleBefore','staleAfter','cancel','loop','silent','invalid','late']){
    const streams=[],posts=[],notes=[],cancel=new AbortController();
    const choice={solo:['wait'],loop:batch,silent:null,invalid:['key',{key:'alt'}]};
    const {transport}=serialTransport(streams,[batch,mode==='normal'?['wait']:batch,
      Object.hasOwn(choice,mode)?choice[mode]:fresh,mode==='loop'?batch:mode==='invalid'?fresh:null],true,mode==='late'?2:-1);
    let reads=0;
    const actor=reviewedSession('private task',t=>notes.push(t),cancel,transport,4,{
      waitTurn:mode!=='off',matchView:()=>{
        reads++;
        if(mode==='cancel'&&reads===2)cancel.abort();
        return !(mode==='staleBefore'||mode==='staleAfter'&&reads===2);
      }});
    const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
    await actor.connect();
    let obs={step:0,jpeg:'/9j/AA=='};
    const run=()=>decide({actor,runtime,signal:cancel.signal,bound:true,observation:obs,
      note:t=>notes.push(t),step:input=>{
        posts.push(input);
        return {type:'observation',step:posts.length,jpeg:mode==='changed'?'/9j/AQ==':obs.jpeg};
      }});
    obs=await run();
    assert.deepEqual(posts,[{action:'WAIT'}]);
    if(mode==='cancel')await assert.rejects(run,/abort/i);
    else{
      const after=await run();
      assert.equal(!!after,!['staleBefore','staleAfter','loop','silent','late'].includes(mode),mode);
      await actor.finish(obs.jpeg);
    }
    const normal=['off','normal','changed'].includes(mode),key=['invalid','fresh'].includes(mode);
    assert.deepEqual(posts.slice(1),key?[{action:'PRESS',key:'b'}]:
      normal||mode==='solo'?[{action:'WAIT'}]:[],mode);
    assert.equal(notes.filter(t=>t==='wait.reconsider').length,normal?0:mode==='loop'?3:1);
    assert.equal(notes.includes('wait.exhausted'),mode==='silent'||mode==='loop');
    assert.equal(notes.includes('decision.unsettled'),mode==='late');
    assert.equal(reads,normal?0:['staleBefore','late'].includes(mode)?1:mode==='invalid'?3:2);
    if(mode==='fresh'){
      const answers=streams[0].filter(e=>e.item?.call_id).map(e=>[e.item.call_id,JSON.parse(e.item.output)]);
      assert.deepEqual(answers.map(([id,r])=>[id,r.posted]),[
        ['unit-0',true],['unit-0-1',false],['unit-1',false],['unit-1-1',false],['unit-2',true]]);
      assert.equal(answers[2][1].status,'wait_must_be_alone_reassess_next_screen');
    }
  }
});

test('offline wait coverage stops at the first divergence, even before a delayed change',()=>{
  const {audit}=require('../benchmarks/wait-audit.cjs');
  const mixed=n=>[{type:'tool_call',id:n+'w',name:'wait'},
    {type:'tool_call',id:n+'i',name:'key'},{type:'unit.done'}];
  const prefix=[...mixed(1),{type:'post',step:0,action:'WAIT',ms:1},
    {type:'stepped',step:1,changed:false,ms:11},
    {type:'tool_result',id:'1w',result:{action:'wait',posted:true,status:'screen_unchanged'}},
    {type:'tool_result',id:'1i',result:{posted:false,status:'one_action_per_step'}},
    {type:'tool.applied',id:'1w'},{type:'tool.applied',id:'1i'}];
  const after=[{type:'post',action:'WAIT',step:1,ms:20},{type:'stepped',changed:true,step:2,ms:33}];
  assert.equal(audit([...prefix,{type:'closed'},...mixed(2)]),null);
  assert.equal(audit([...prefix,{type:'unit.done'},...mixed(2)]),null);
  assert.deepEqual(audit([...prefix,...mixed(2)]),{step:1,effect:'unknown',ms:''});
  assert.deepEqual(audit([...prefix,...mixed(2),...after,...mixed(3)]),{step:1,effect:'changed',ms:13});
});

test('wait arbitration requires a checked profile, is fingerprinted and cannot stack with extra attempts',()=>{
  const {profileFor}=require('../benchmarks/verified.cjs');
  const probe=(wait,check='1',extra='0')=>require('node:child_process').spawnSync(process.execPath,
    [require.resolve('../benchmarks/verified.cjs'),'--profile'],{env:{...process.env,FD_OSWORLD_TRACK:'solo',
      FD_OSWORLD_POLICY:'bound',FD_OSWORLD_INTERFACE:'grouped',FD_OSWORLD_WAIT_TURN:wait,
      FD_OSWORLD_CHECK_POINTER:check,FD_OSWORLD_FOLLOWUP:extra}});
  assert.equal(profileFor().waitTurn,false);
  const enabled=JSON.parse(probe('1').stdout);
  assert.equal(enabled.waitTurn,true);
  assert.notEqual(enabled.actorHash,JSON.parse(probe('0').stdout).actorHash);
  for(const result of [probe('1','0'),probe('1','1','1'),probe('on')])assert.notEqual(result.status,0);
});

if(process.env.FD_WAIT_PLAYWRIGHT)test('mixed wait arbitration on isolated Chromium (scripted proposals)',async()=>{
  const {chromium}=require(process.env.FD_WAIT_PLAYWRIGHT);
  const {image,post}=require('./browser-options.cjs');
  const {reviewedSession,toolsFor}=require('../benchmarks/verified.cjs');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const browser=await chromium.launch({headless:true});
  try{
    for(const mode of ['control','retry','delayed','changed','late']){
      const page=await browser.newPage({viewport:{width:1920,height:1080},offline:true});
      try{
        await page.setContent('<style>body{margin:0}button{height:100vh;width:50%;font-size:32px}</style>'+
          '<button>Left</button><button>Right</button>');
        await page.evaluate(()=>{
          window.changes=[];
          document.onclick=e=>{window.changes.push(e.target.textContent);e.target.textContent='Posted'};
        });
        const click=x=>['pointer',{kind:'click',point:x+',500'}];
        const batch=[['wait'],click(250)],posts=[],streams=[],cancel=new AbortController();
        const {transport}=serialTransport(streams,[batch,batch,click(750)]);
        let reads=0;
        const match=async jpeg=>{
          const n=++reads;
          if((mode==='delayed'&&n===1)||(mode==='late'&&n===3))
            await page.evaluate(()=>{document.body.style.opacity='0.7'});
          return (await image(page,0)).jpeg===jpeg;
        };
        const actor=reviewedSession('Fixture',()=>{},cancel,transport,4,{
          waitTurn:mode!=='control',checkPointer:match,matchView:match});
        const runtime=createRuntime({plugins:[{id:'computer',tools:()=>toolsFor('bound')}]});
        await actor.connect();
        let obs=await image(page,0);
        for(let i=0;i<2;i++){
          const next=await decide({actor,runtime,signal:cancel.signal,observation:obs,bound:true,note(){},
            async step(input){
              posts.push(input.action);
              await post(page,input);
              if(mode==='changed'&&!i)await page.evaluate(()=>{document.body.style.opacity='0.7'});
              return image(page,i+1);
            }});
          if(!next)break;
          obs=next;
        }
        await actor.finish(obs.jpeg);
        assert.deepEqual(posts,mode==='retry'?['WAIT','CLICK']:
          ['control','changed'].includes(mode)?['WAIT','WAIT']:['WAIT'],mode);
        assert.deepEqual(await page.evaluate(()=>window.changes),mode==='retry'?['Right']:[],mode);
      }finally{await page.close()}
    }
  }finally{await browser.close()}
});
