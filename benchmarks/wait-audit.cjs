#!/usr/bin/env node
'use strict';
// Read-only coverage, never a task score. No actor, tools or judge access.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {WaitTurn}=require('../FlagDive/plugins/computer/wait-turn.cjs');

function audit(events){
  let guard=new WaitTurn(),step=0,view=0,hit,posted;
  for(const e of events){
    if(hit){
      // The original path is no longer a prediction. Report the actual
      // next transition only, without feeding it back to the detector.
      if(e.type==='post')posted=e;
      if(posted&&e.type==='stepped'){
        assert.equal(e.step,posted.step+1);
        const effect=posted.action!=='WAIT'?'other':e.changed===false?'unchanged':
          e.changed===true?'changed':'unknown';
        return {...hit,effect,ms:e.ms-posted.ms};
      }
      continue;
    }
    if(e.type==='closed'){guard=new WaitTurn();continue}
    if(e.type==='stepped'){
      step=e.step;
      // The operator hands the next observation directly to the actor.
      // Historical records have change bits, not fresh live view checks.
      if(e.changed!==false)view++;
    }
    if(e.type==='unit.done'){
      if(guard.end(view).repeat)hit={step};
    }else guard.observe(e.type,e);
  }
  return hit?{...hit,effect:'unknown',ms:''}:null;
}

if(require.main===module){
  const root=process.argv[2];
  const read=f=>JSON.parse(fs.readFileSync(path.join(root,f),'utf8'));
  const {order,profile}=read('plan.json');
  assert.ok(['solo','owl4b'].includes(profile.track));
  assert.equal(new Set(order).size,order.length);
  const rows=order.map((task,index)=>{
    const dir=String(index+1).padStart(3,'0');
    const result=read(dir+'/outcome.json');
    assert.equal(result.domain+'/'+result.id,task);
    assert.deepEqual(result.profile,profile);
    const events=fs.readFileSync(path.join(root,dir,'events.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
    assert.equal(events[0].actorHash,profile.actorHash);
    assert.equal(events[0].domain+'/'+events[0].id,task);
    const hit=audit(events);
    return [profile.track+'-'+dir,Number(!!hit),hit?.step,hit?.effect,hit?.ms].join(',');
  });
  console.log(['trial,eligible,step,original_effect,original_step_ms',...rows].join('\n'));
}
module.exports={audit};
