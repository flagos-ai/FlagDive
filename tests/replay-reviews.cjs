'use strict';
// Offline detector comparison only. No transport, actor or input driver.
const {DecisionGuard}=require('../FlagDive/plugins/computer/guards.cjs');

function replay(events,views=false){
  const guard=new DecisionGuard(),requested=new Map(),posted=new Set();
  const frames=new Map();
  let shown;
  let unit=0,changed=0,applied=0,advisory,closed=false;
  for(const e of events){
    const {type,id}=e;
    if(type==='result')return {unit,posted:posted.size,changed,applied,advisory:advisory??null};
    if(type==='unit.done')unit++;
    if(views&&type==='capture')frames.set(id,{stamp:e.stamp,epoch:e.epoch});
    if(views&&type==='frame')shown=frames.get(e.capture_id);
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
      if(e.changed===true)changed++;
      if(views&&!closed){
        const hint=guard.effect(id,requested.get(id),unit,e.changed,frames.get(e.from),shown);
        if(hint){
          advisory={post:posted.size,ms:e.ms,hint};
          closed=true;
        }
      }else if(e.changed===true){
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

// Count eligible denials only. This cannot reconstruct a different decision,
// a newly issued call or an asynchronous preflight in a counterfactual run.
function denials(events){
  const {DenialLoop}=require('../FlagDive/plugins/computer/serial.cjs');
  const loop=new DenialLoop(),queue=new Set(),calls=new Map(),acks=new Map();
  let unit=0,original,candidate;
  for(const e of events){
    const {type,id}=e;
    if(type==='result'){
      function position(tag){
        if(!tag)return null;
        const ids=tag.unit&&acks.get(tag.unit);
        return {at:tag.ms,behind:ids?ids.length-1-ids.indexOf(tag.id):null};
      }
      return {original:position(original),candidate:position(candidate)};
    }
    if(type==='unit.done')unit++;
    if(type==='tool_call')calls.set(id,e);
    if(type==='input.queued')queue.add(id);
    if(type==='input.resumed')queue.delete(id);
    if(type==='input.posted'||type==='rtc.gap'||type==='rtc.backpressure'||
      type==='wire'&&e.kind==='response.done'&&e.status==='cancelled')loop.reset();
    if(type==='input.rejected'){
      queue.delete(id);
      const call=calls.get(id);
      const next=calls.get(queue.values().next().value);
      if(call&&loop.rejected(id,call.name,call.args,e.reason,unit,next))candidate??={id,ms:e.ms};
    }
    if(type==='decision.review')original??={id,ms:e.ms};
    if(type==='tool.applied'){
      calls.delete(id);
      loop.consumed(id,unit,e.unit_id);
      if(!acks.has(e.unit_id))acks.set(e.unit_id,[]);
      acks.get(e.unit_id).push(id);
      for(const tag of [original,candidate])if(tag?.id===id)tag.unit=e.unit_id;
    }
  }
  throw Error('Incomplete trace');
}

// Stop at the first new veto. All subsequent observations would depend
// on a different execution and cannot establish avoided inputs or success.
function sustained(events){
  const {InputGuard}=require('../FlagDive/plugins/computer/live-input.cjs');
  const current=new InputGuard(),candidate=new InputGuard({sustained:true});
  const frames=new Map(),requests=new Map(),posted=new Set();
  let shown,first=null,n=0;
  const denied=(guard,command,frame)=>{
    try{guard.check(command,frame)}
    catch(err){if(err.message==='repeated_without_change')return true}
    return false;
  };
  for(const e of events){
    if(e.type==='result')return first;
    if(first)continue;
    if(e.type==='capture')frames.set(e.id,e);
    if(e.type==='frame'&&!e.retired&&e.app!=='Mask'){
      shown=frames.get(e.capture_id);
      candidate.observe(shown);
    }
    if(e.type==='rtc.gap'||e.type==='rtc.backpressure'||e.type==='input.rejected'&&e.reason==='expired_input'||
        e.type==='wire'&&e.kind==='response.done'&&e.status==='cancelled')candidate.resetSeries();
    if(e.type==='input.request'){
      const command={action:e.action};
      for(const k of ['at','key','end','text'])if(k in e)command[k]=e[k];
      const before=frames.get(e.frame);
      if(!before?.stamp)throw Error('Missing input frame');
      requests.set(e.id,{command,before});
      if(denied(candidate,command,before)&&!denied(current,command,before))
        first={prior:n,ms:e.ms,action:command.action};
    }
    if(e.type==='input.posted'){
      n++;
      posted.add(e.id);
      for(const g of [current,candidate])g.posted(requests.get(e.id).command);
    }
    if(e.type==='input.review'){
      if(!posted.has(e.id))throw Error('Unverified post');
      const {command,before}=requests.get(e.id);
      for(const g of [current,candidate])g.record(command,before,e.changed===undefined?null:shown,e.changed);
    }
  }
  throw Error('Incomplete trace');
}

// Reconstruct receipt eligibility, not the actor's asynchronous preflight.
// In particular a decision after an earlier cue is not a paired outcome.
function recovery(events){
  const {DenialLoop}=require('../FlagDive/plugins/computer/serial.cjs');
  const loop=new DenialLoop(),guard=new DecisionGuard(),calls=new Map(),states=new Map();
  let generation=0,unit=0,cue,accepted,boundary,terminal,proposal,closed=false;
  for(const e of events){
    const {type,id}=e;
    if(type==='result')return {inline:cue?.unit??null,confirmed:accepted??null,
      boundary:boundary??null,terminal:terminal??null};
    if(type==='operator.cutoff'||type==='input.end'||type==='revoked'||
        type==='decision.request'&&e.retry||type==='finish.review')closed=true;
    if(closed)continue;
    if(type==='rtc.gap'||type==='rtc.backpressure'||
        type==='wire'&&e.kind==='response.done'&&e.status==='cancelled'){
      loop.reset();
      guard.posted();
      generation++;
    }
    if(type==='tool_call'){
      states.set(id,'waiting');
      calls.set(id,e);
    }
    if(type==='input.posted'){guard.posted();loop.reset()}
    if(type==='input.rejected'&&calls.has(id)&&e.name!=='finish'){
      const call=calls.get(id);
      loop.rejected(id,call.name,call.args,e.reason,unit);
      guard.rejected(generation,id,unit);
    }
    if(type==='decision.review'&&!cue){
      guard.request(generation,{cycle:true,receipt:true,id},()=>({fresh:true}));
      cue={id,unit};
    }
    if(type==='tool_result'){
      states.set(id,'sent');
      if(id===proposal?.id&&e.result?.action==='finish'&&e.result.posted===true)
        terminal=proposal.unit;
    }
    if(type==='tool.received')states.set(id,'received');
    if(type==='tool.applied'){
      states.delete(id);calls.delete(id);
      if(cue?.id===id&&e.unit_id==='unit_'+unit)accepted=unit;
      guard.consumed(id,unit,e.unit_id);
      loop.consumed(id,unit,e.unit_id);
    }
    if(type==='pi.dispatch'&&e.name==='finish'&&cue&&guard.reviewFinish(generation))
      proposal={id,unit};
    if(type==='unit.done'){
      if(e.index!==unit)throw Error('Broken clock');
      if(loop.onlyDeniedRepeats(unit,e.unit_id,states))boundary??=unit;
      unit++;
    }
  }
  throw Error('Incomplete trace');
}

if(require.main===module){
  const fs=require('node:fs');
  const views=process.argv[2]==='--views';
  const refused=process.argv[2]==='--denials';
  const longer=process.argv[2]==='--sustained';
  const cues=process.argv[2]==='--recovery';
  for(const path of process.argv.slice(views||refused||longer||cues?3:2)){
    const events=fs.readFileSync(path,'utf8').trim().split('\n').map(JSON.parse);
    console.log(JSON.stringify(cues?recovery(events):longer?sustained(events):refused?denials(events):replay(events,views)));
  }
}
module.exports={replay,denials,sustained,recovery};
