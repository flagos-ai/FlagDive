'use strict';
const {resolve}=require('../../../third_party/desktop-feedback/guard.cjs');
const {sameActions}=require('../../../third_party/desktop-feedback/stream.cjs');

// Local facts only. The same boundary governs new input and requests for
// another decision. Neither tool arguments nor the user brief enter here.
function barriers({closed,retired,pending,fresh,unseen,batch,release}){
  return [
    closed&&{action:'escalate',owner:'session',reason:'session_closed'},
    retired&&{action:'escalate',owner:'generation',reason:'retired_action'},
    batch?.conflict&&!release&&{action:'block',owner:'batch',reason:'conflicting_actions'},
    pending&&{action:'block',owner:'delivery',reason:'receipt_pending'},
    !fresh&&{action:'block',owner:'video',reason:'stale_observation'},
    unseen&&{action:'block',owner:'review',reason:'await_fresh_view'}
  ];
}

// A short repeating sequence can change every frame. Check only completed
// blocks of fixed-width digests. The next action must also match the phase.
function repeats(history,next){
  if(history.length>=4&&history.slice(-4).every(e=>e.key===next))return true;
  for(let width=2;width<=4;width++){
    const start=history.length-3*width;
    if(start<0)break;
    if(history[start].key!==next)continue;
    const blocks=[];
    for(let i=start;i<history.length;i+=width)
      blocks.push(history.slice(i,i+width).map(e=>e.key).join(''));
    if(sameActions(blocks))return true;
  }
  return false;
}

class DecisionGuard {
  #reminded=false;
  #retried=false;
  #advisory;
  #refusal;
  #unposted;
  #history=[];
  #pending;
  get canRetry(){return !this.#retried}
  rejected(generation,inputId,unit){
    this.#refusal=generation;
    if(inputId)this.#unposted={generation,id:inputId,unit};
  }
  posted(){this.#refusal=this.#unposted=this.#advisory=undefined}
  // A response can end within one uninterrupted task. Carry only the
  // consumed negative fact. Never transfer a retry or a queued command.
  responseEnded(previous,current){
    const fact=this.#unposted;
    if(fact?.seen&&fact.generation===previous)fact.generation=current;
    this.#advisory=undefined;
  }
  // Called only for an isolated model finish after Pi preflight. A failed
  // optional action does not prove failure of the goal. Check at most once.
  reviewFinish(generation){
    const fact=this.#unposted;
    if(!fact?.seen||fact.generation!==generation)return false;
    // An inline review may itself be ignored. Only a *later* refusal
    // consumed in this generation can justify one fresh terminal check.
    if(!this.canRetry&&!(this.#advisory?.generation===generation&&
      fact.unit>this.#advisory.applied&&fact.applied>fact.unit))return false;
    this.#advisory=undefined;
    this.#retried=true;
    return true;
  }
  resetSeries(){this.#history=[];this.#pending=undefined}
  // A stable view can hide progress (e.g. caret movement). Report only
  // what the camera established. Never infer failure or cancel an input.
  effect(id,input,unit,changed,before,after){
    if(changed===true)return this.changed(id,input,unit)?'check_goal':undefined;
    if(changed!==false||!before?.stamp||!Number.isSafeInteger(before.epoch)||
        after?.stamp!==before.stamp||after.epoch!==before.epoch)return this.resetSeries();
    const scene=require('node:crypto').createHash('sha256')
      .update(JSON.stringify([before.epoch,before.stamp])).digest('hex');
    if(this.#record(id,scene,unit,true))return 'no_visible_progress_reassess';
  }
  // A changing screen may be animated. Repeated, confirmed inputs warrant
  // at most one advisory in a real result, never a synthetic action or denial.
  changed(id,input,unit){
    const key=require('node:crypto').createHash('sha256').update(JSON.stringify(input)).digest('hex');
    return this.#record(id,key,unit,false);
  }
  #record(id,key,unit,still){
    if(this.#reminded)return false;
    if(!Number.isSafeInteger(unit)||unit<0){this.resetSeries();return false}
    if(still&&this.#pending?.still&&this.#pending.key===key&&this.#pending.unit===unit)return false;
    const previous=this.#history.at(-1);
    if(this.#pending||previous&&(unit<previous.unit||unit-previous.unit>4||
        previous.still!==still||still&&previous.key!==key))this.resetSeries();
    if(repeats(this.#history,key)){
      this.#reminded=true;
      this.resetSeries();
      return true;
    }
    this.#pending={id,key,unit,still};
    return false;
  }
  consumed(id,unit,receipt){
    const confirmed=Number.isSafeInteger(unit)&&unit>=0&&receipt==='unit_'+unit;
    if(id&&this.#advisory?.id===id){
      if(confirmed)this.#advisory.applied=unit;
      delete this.#advisory.id;
    }
    if(this.#unposted?.id===id&&id){
      this.#unposted.seen=true;
      if(confirmed)this.#unposted.applied=unit;
      delete this.#unposted.id;
    }
    const pending=this.#pending;
    if(!pending||id!==pending.id)return;
    this.#pending=undefined;
    if(!Number.isSafeInteger(unit)||unit<pending.unit||unit-pending.unit>4||
        (receipt!==undefined&&receipt!=='unit_'+unit))return this.resetSeries();
    const previous=this.#history.at(-1);
    if(previous?.unit===unit){
      if(previous.key!==pending.key)this.resetSeries();
      return;
    }
    if(previous&&unit-previous.unit>4)this.resetSeries();
    this.#history.push({key:pending.key,unit,still:pending.still});
    if(this.#history.length>12)this.#history.shift();
  }
  // A blocked hint spends neither budget.
  request(generation,{idle,cycle,receipt,id},snapshot){
    const retry=this.canRetry&&this.#refusal===generation;
    if(receipt&&!cycle)return;
    const remind=!receipt&&idle&&!this.#reminded;
    if(!remind&&!(retry&&(cycle||idle)))return;
    const result=resolve([
      ...barriers(snapshot()),
      retry&&{action:'inject',owner:'recovery',category:'decision',reason:'retry'},
      remind&&{action:'inject',owner:'idle',category:'decision',reason:'remind'}
    ]);
    if(result.action!=='inject')return;
    const {reason,owner}=result.hints[0];
    if(reason==='retry')this.#retried=true;
    else {this.#reminded=true;this.resetSeries()}
    if(receipt){
      if(id)this.#advisory={generation,id};
      return {review:'check_goal',owner,retry:true};
    }
    return {type:'rtc.'+reason,owner,retry:reason==='retry'};
  }
}
// One instance per serial input context. Delivery is not evidence of an
// effect. Keep no screenshots, arguments, target labels or expected answers.
class ScreenReview {
  #pending;
  #pointer=false;
  #waits=0;
  #prompted=false;
  #challenged=false;
  sent(id,{posted,action,status}){
    if(posted!==true)return;
    const unchanged=status==='screen_unchanged';
    const wait=unchanged&&action==='wait';
    const pointer=unchanged&&['click','double_click','right_click','drag_to','drag'].includes(action);
    // Any intervening edit, unknown effect or visual change retires the
    // observation. A passive wait can expose a delayed transition.
    if(!wait)this.#pointer=false;
    if(!wait)this.#waits=0;
    this.#pending={id,pointer,wait};
    if(wait&&this.#waits&&!this.#prompted){
      this.#prompted=true;
      return 'check_goal';
    }
  }
  consumed(id){
    const current=this.#pending;
    if(!current||current.id!==id)return;
    if(current.wait)this.#waits++;
    if(current.pointer)this.#pointer=true;
    this.#pending=undefined;
  }
  reviewFinish(){
    if(this.#pending||!this.#pointer||this.#challenged)return false;
    this.#challenged=true;
    return true;
  }
}
// One per task. A visual contradiction can challenge an early stop.
// Neither a positive reading nor a missing observation authorizes an edit.
class OutcomeReview {
  #mode='open';
  #stamp;
  get needsCheck(){return this.#mode==='open'}
  bind(state,stamp){
    if(!this.needsCheck||!stamp)throw Error('invalid review lifecycle');
    this.#mode=state==='contradicted'?'conflict':state==='satisfied'?'terminal':'unverified';
    this.#stamp=stamp;
  }
  get unresolved(){return this.#mode==='unverified'}
  get needsView(){return this.#mode!=='open'&&this.#mode!=='spent'}
  check(stamp,{finish,fail}){
    if(!this.needsView)return;
    if(this.unresolved)throw Error('outcome_unverified');
    if(stamp!==this.#stamp)throw Error('scene_changed');
    if(this.#mode==='terminal'&&!finish&&!fail)throw Error('terminal_review_only');
    if(this.#mode==='conflict'&&finish)throw Error('visible_conflict');
  }
  observed(stamp){
    if(this.#mode==='conflict'&&stamp&&stamp!==this.#stamp){
      this.#mode='spent';
      this.#stamp=undefined;
    }
  }
}
// An explicit passive wait, only for sources that allow fresh observations.
// The capture provider owns scope checks and must return a new sample on
// each read. Matching pixels do not establish readiness or task success.
async function observeWait(signal,before,capture){
  if(!before?.stamp||before.epoch==null)throw Error('missing_wait_origin');
  const {observeAfterInput}=require('../../../third_party/desktop-feedback/stream.cjs');
  signal.throwIfAborted();
  const active=AbortSignal.any([signal,AbortSignal.timeout(2000)]);
  const stopped=Promise.withResolvers();
  const stop=()=>stopped.reject(active.reason);
  active.addEventListener('abort',stop,{once:true});
  const started=performance.now();
  let last,samples=0,settled=false;
  const observe=observeAfterInput(active,()=>capture(active),frame=>{
    if(!frame?.stamp||frame.epoch!==before.epoch)throw Error('scene_changed');
    samples++;
    settled=frame.stamp!==before.stamp&&last?.stamp===frame.stamp;
    last=frame;
    return settled||performance.now()-started>=1500;
  },Array(15).fill(100));
  try{
    // Browser and OS capture calls do not always support cancellation.
    // Discard late pixels, even if the read completes after ownership changed.
    await Promise.race([observe,stopped.promise]);
    active.throwIfAborted();
    return {frame:last,samples,settled};
  }finally{active.removeEventListener('abort',stop)}
}
module.exports={barriers,DecisionGuard,ScreenReview,OutcomeReview,observeWait};
