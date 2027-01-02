'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {score}=require('./prefix-score.cjs');
const ids=new Set(),actions=new Set(),pairs=new Map(),assents=new Map();
for(const arm of process.argv.slice(3)){
  const rows=fs.readFileSync(path.join(process.argv[2],'ps1-all-'+arm+'.log'),'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(rows.map(x=>x.index).join(),'1,2,3,4,5');
  let passes=0,rejected=0,fresh=0;
  for(const row of rows){
    const get=k=>row.events.filter(e=>e.event===k);
    const id=get('start')[0].task_id;
    assert(id&&!ids.has(id));ids.add(id);
    for(const e of get('submitted')){
      assert(e.id&&!actions.has(e.id));actions.add(e.id);
    }
    const binding=get('clip').map(e=>e.sha);
    if(arm==='saved-serial')pairs.set(row.index,binding);
    if(['saved-parallel','saved-lead'].includes(arm)&&pairs.has(row.index))assert.deepEqual(binding,pairs.get(row.index));
    if(['saved-aside','saved-clarify','saved-guard','saved-state'].includes(arm)){
      const {task_id,ms,clarify,guard,distinguish,...profile}=get('start')[0];
      const clips=get('clip').map(({sha,samples})=>({sha,samples}));
      if(arm==='saved-aside'||arm==='saved-clarify'&&!assents.has(row.index))assents.set(row.index,{profile,clips});
      else if(assents.has(row.index)){
        const prev=assents.get(row.index);
        assert.deepEqual(profile,prev.profile);
        assert.deepEqual(clips.slice(0,prev.clips.length),prev.clips);
      }
    }
    const outcome=score(row,arm);
    if(!outcome.strict&&!outcome.fresh)continue;
    if(outcome.strict)passes++;else fresh++;
    const tamper=(name,make,unbound=false)=>{
      const test=structuredClone(row);
      make((k,i=0)=>test.events.filter(e=>e.event===k).at(i),test);
      if(unbound)assert.throws(()=>score(test,arm),/^Error: Unbound profile$/,name);
      else{
        const r=score(test,arm);
        assert(!r.strict&&!r.fresh,name);
      }
      rejected++;
    };
    tamper('wrong audio',e=>e('clip',2).sha='wrong');
    tamper('work before pause',e=>e('submitted').revision--);
    tamper('control before endpoint',e=>e('quiet').seq++);
    tamper('stale second control',e=>e('route.end',1).revision--);
    tamper('duplicate ticket',e=>e('route.end',1).id=e('route.end').id);
    tamper('unconfirmed pause',e=>e('classification').intent='hold');
    tamper('early followup',e=>e('clip',2).ms=e('discard').ms);
    tamper('lost receipt',e=>e('receipt').id='lost');
    tamper('unknown prefix',e=>e('verified').hash='bad');
    tamper('edited file',(_,r)=>r.document+='*');
    tamper('false completion',e=>e('cutoff').reason='error');
    tamper('revived speech',(e,r)=>r.events.push({event:'sink',active:true,ms:e('cutoff').ms}));
    if(get('control.branch').length){
      tamper('wrong branch',e=>e('control.branch').turn++);
      tamper('wrong audio span',e=>e('control.branch').blocks--);
      tamper('old revision',e=>e('control.branch').revision--);
      tamper('unexpected checkpoint',e=>delete e('start').branch,['saved-clarify','saved-guard','saved-state'].includes(arm));
      tamper('invalid checkpoint timing',e=>e('control.branch').prep_ms=-1);
      tamper('late checkpoint',e=>e('control.branch').ms=e('cutoff').ms);
    }
    if(get('control.reread').length){
      assert(!outcome.first);
      tamper('wrong retry phase',e=>e('control.reread').seq--);
      tamper('expired retry',e=>e('control.reread').revision--);
      tamper('truncated retry',e=>e('control.reread').blocks--);
      tamper('unclosed retry',e=>e('control.reread').status='invalidated');
      tamper('retry after grant',e=>e('control.reread').ms=e('cutoff').ms);
      tamper('retry without consent',e=>delete e('start').reread);
      tamper('duplicate retry',(e,r)=>r.events.push({...e('control.reread')}));
    }
    if(outcome.fresh){
      assert(!outcome.strict&&!outcome.first&&!outcome.acknowledged&&!outcome.early);
      tamper('wrong clarification turn',e=>e('clarification.requested').turn--);
      tamper('late clarification',e=>e('clarification.requested').ms=e('clip',3).ms);
      if(['saved-guard','saved-state'].includes(arm))tamper('unattributed refusal',e=>e('lane.rejected').reason='unknown');
      tamper('partial command',e=>e('lane.rejected').calls++);
      tamper('pre-endpoint rejection',e=>e('lane.rejected').seq=e('quiet',1).seq-1);
      tamper('rejected authority',e=>e('discard',1).intent='carry');
      tamper('unexpected route',(e,r)=>r.events.push({...e('route.end')}));
      tamper('wrong fourth clip',e=>e('clip',3).sha='wrong');
      tamper('unauthorized regrant',e=>e('handoff',1).revision--);
    }else if(['saved-aside','saved-clarify','saved-guard','saved-state'].includes(arm)){
      tamper('missing assent',e=>e('route.end',1).intent='hold');
      tamper('renewed too soon',e=>e('clip',3).ms=e('discard',1).ms);
      tamper('reused third control',e=>e('route.end',2).id=e('route.end',1).id);
      tamper('unbound third recording',e=>e('clip',3).sha='wrong');
    }
    if(arm==='saved-stop'){
      tamper('late handoff',(e,r)=>r.events.push({...e('handoff'),revision:3}));
      tamper('cancel with proposal',(e,r)=>r.events.push({event:'proposal.start'}));
    }else{
      tamper('unquoted carry',e=>e('route.end',-1).work='');
      tamper('different job',e=>e('handoff',1).goal+='*');
      tamper('no post-resume verification',e=>e('rechecked',-1).phase='unknown');
      tamper('different disk',e=>e('rechecked',-1).hash='unknown');
      tamper('stale next screen',e=>e('rechecked',-1).frame=Number.MAX_SAFE_INTEGER);
      tamper('stale commit',e=>e('submitted',-1).revision--);
      if(outcome.prepared)tamper('pre-pause preview',e=>e('proposal.start').revision--);
    }
  }
  console.log({arm,passes,...(fresh?{fresh}:{}),rejected});
}
console.log({unique:ids.size,actions:actions.size});
