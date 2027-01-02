'use strict';
// Offline detector comparison only. No transport, actor or input driver.
const {DecisionGuard}=require('../FlagDive/plugins/computer/guards.cjs');

function replay(events){
  const guard=new DecisionGuard(),requested=new Map(),posted=new Set();
  let unit=0,changed=0,applied=0,advisory,closed=false;
  for(const e of events){
    const {type,id}=e;
    if(type==='result')return {unit,posted:posted.size,changed,applied,advisory:advisory??null};
    if(type==='unit.done')unit++;
    if(type==='rtc.gap'||type==='rtc.backpressure'||
        type==='wire'&&e.kind==='response.done'&&e.status==='cancelled')guard.resetSeries();
    if(type==='decision.request'&&!e.retry)closed=true; // shared idle budget
    if(type==='input.request'){
      const command={action:e.action};
      for(const k of ['at','key','end','text'])if(k in e)command[k]=e[k];
      requested.set(id,command);
    }
    if(type==='input.posted'){
      if(!requested.has(id)||posted.has(id))throw Error('Unmatched post');
      posted.add(id);
    }
    if(type==='input.review'){
      if(!posted.has(id)||!requested.has(id))throw Error('Unmatched review');
      if(e.changed===true){
        changed++;
        if(!closed&&guard.changed(id,requested.get(id),unit)){
          advisory={post:posted.size,ms:e.ms};
          closed=true;
        }
      }else guard.resetSeries();
      requested.delete(id);
    }
    if(type==='tool.applied'){
      guard.consumed(id,unit,e.unit_id);
      if(posted.has(id))applied++;
    }
  }
  throw Error('Incomplete trace');
}

if(require.main===module){
  const fs=require('node:fs');
  for(const path of process.argv.slice(2)){
    const events=fs.readFileSync(path,'utf8').trim().split('\n').map(JSON.parse);
    console.log(JSON.stringify(replay(events)));
  }
}
module.exports={replay};
