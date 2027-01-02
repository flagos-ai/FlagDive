'use strict';

// Recorded trials only. Move endings close to a one-second boundary into
// the middle of a unit. Never trim, stretch or replay the command.
function leadMs(pcmBytes){
  const phase=(pcmBytes/32)%1000;
  return phase<150||phase>750?500:0;
}

// One writer, at most three dependent proposals. Each proposal is still
// checked by Pi and the guest against a freshly observed window at dispatch.
class SerialActions {
  queue=[];
  generation=0;
  running=false;
  edited=false;
  observed=false;
  constructor({signal,snapshot,note,refuse,execute,live=false}){
    Object.assign(this,{signal,snapshot,note,refuse,execute,live});
  }
  suspend(){
    // Retire the backlog without discarding a pending native readback.
    // Cancellation and changes of scope still invalidate the generation.
    this.last=undefined;
    this.observed=this.edited=false;
    for(const item of this.queue.splice(0))this.refuse(item.id,item.name,'Video suspended');
  }
  invalidate(){
    this.generation++;
    this.last=undefined;
    this.observed=false;
    this.edited=false;
  }
  record(command,before,after,changed){
    this.last={command,stamp:after.stamp,epoch:after.epoch,switched:before.stamp!==after.stamp};
    if(this.last.switched)this.edited=false;
    if(command.action==='type'||['backspace','ctrl+z'].includes(command.key))this.edited=true;
    if(command.key==='ctrl+s')this.edited=false;
    this.observed=changed||this.last.switched||command.key==='ctrl+s';
  }
  check(command,frame){
    const same=this.last?.stamp===frame.stamp&&this.last.epoch===frame.epoch;
    if(command.action==='finish'&&(!same||!this.observed))throw Error('Unverified finish');
    if(command.key==='ctrl+s'&&(!same||!this.edited))throw Error('No preceding edit');
  }
  enqueue(id,name,args,batch,decision){
    if(this.signal.aborted)return;
    if(this.queue.length>=(this.live?1:3))return this.refuse(id,name,'Queue full');
    const queued=this.running;
    if(queued)this.note('input.queued',{id,name,depth:this.queue.length+1});
    const origin=this.live&&queued?this.snapshot():null;
    this.queue.push({id,name,args,queued,origin,batch,decision,generation:this.generation,at:performance.now()});
    if(!queued)return this.drain();
  }
  async drain(){
    this.running=true;
    try{
      while(this.queue.length&&!this.signal.aborted){
        const {id,name,args,queued,origin,at,generation,batch,decision}=this.queue.shift();
        const frame=this.snapshot();
        if(queued&&this.live){
          // The live backend only releases its own outstanding input lease.
          // A changing slider or drag preview must not strand the button.
          // A release never acquires a new target or outlives its epoch.
          const age=performance.now()-at;
          const valid=origin&&frame&&generation===this.generation&&age<=500&&origin.epoch===frame.epoch;
          const allowed=valid&&(name==='release'||(frame.id>origin.id&&origin.stamp===frame.stamp&&
            ['click','move','drag','key'].includes(name)));
          if(!allowed){
            this.refuse(id,name,'Stale dependent action',generation);
            continue;
          }
          this.note('input.resumed',{id,name,wait_ms:Math.round(age)});
        }else if(queued){
          const age=performance.now()-at;
          const same=frame&&frame.stamp===this.last?.stamp&&frame.epoch===this.last.epoch;
          // Never replay coordinates against a different scene or switch
          // straight back after a preceding click already changed focus.
          const safe=name==='finish'||name==='type'||(name==='key'&&args.key==='ctrl+s')||
            (name==='switch_app'&&this.last?.command.action==='click'&&!this.last.switched);
          if(generation!==this.generation||age>2200||!same||!safe||(this.last?.focusOnly&&name!=='type')){
            this.invalidate();
            this.refuse(id,name,'Stale dependent action');
            continue;
          }
          this.note('input.resumed',{id,name,wait_ms:Math.round(age)});
        }
        // A matching later frame can validate the queued proposal but
        // cannot restart its lifetime. Preserve the original observation.
        await this.execute(id,name,args,generation,batch,origin??frame,decision);
      }
    }finally{this.running=false;this.queue.length=0}
  }
}
// A busy loop can keep resetting an inactivity timer. Compare only
// definitively unposted actions across distinct consumed receipt units.
// Never retain payloads or use a failed proposal as a retry command.
function recoverableDenial(reason){
  return ['target_changed','scene_changed','expired_target','repeated_without_change',
    'pointer_already_there','release_required','nothing_held','invalid point','invalid input'].includes(reason);
}
class DenialLoop {
  #waiting=new Map();
  #recent=[];
  #unit;
  #receipt;
  #deferred=false;
  reset(){
    this.#waiting.clear();
    this.#recent=[];
    this.#unit=undefined;
    this.#receipt=undefined;
    this.#deferred=false;
  }
  rejected(id,name,args,reason,unit,next){
    if(!recoverableDenial(reason))return;
    const fields=Object.keys(args).sort().map(k=>[k,args[k]]);
    const digest=require('node:crypto').createHash('sha256').update(JSON.stringify([name,fields,reason])).digest('hex');
    this.#waiting.set(id,digest);
    if(this.#waiting.size>8)this.#waiting.delete(this.#waiting.keys().next().value);
    // This proposal does not count as another consumed refusal. A changed
    // strategy must not inherit a hint from an unrelated earlier cycle.
    const due=Number.isSafeInteger(unit)&&unit>=this.#unit&&unit-this.#unit<=4&&
      this.stalled&&this.#recent.slice(-2).includes(digest);
    // Never delay a result. If an identical proposal is already queued,
    // let the next eligible refusal carry the advisory. Skip at most once
    // before progress or invalidation, even if the queue stays busy.
    if(due&&!this.#deferred&&next?.name===name&&require('node:util').isDeepStrictEqual(next.args,args)){
      this.#deferred=true;
      return false;
    }
    return due;
  }
  atBoundary(unit,receipt){
    return unit===this.#unit&&receipt===this.#receipt&&this.stalled;
  }
  // A pending server ACK for an already refused duplicate cannot turn
  // into a desktop write. Everything else, including a changed strategy,
  // still blocks the request. Never clear the actual receipt ledger.
  onlyDeniedRepeats(unit,receipt,calls){
    if(receipt!=='unit_'+unit||!this.atBoundary(unit,receipt))return false;
    let matching=false;
    const cycle=this.#recent.slice(-2);
    for(const [id,state] of calls){
      if(state==='applied')continue;
      if((state!=='sent'&&state!=='received')||!cycle.includes(this.#waiting.get(id)))return false;
      matching=true;
    }
    return matching;
  }
  consumed(id,unit,receipt=unit){
    const key=this.#waiting.get(id);
    this.#waiting.delete(id);
    if(!Number.isSafeInteger(unit)||unit<0)return;
    // The decisive refusal may not be the final ACK in a batch. Keep
    // its verdict through that batch only, without counting it twice.
    if(unit===this.#unit&&receipt===this.#receipt)return this.stalled;
    if(!key)return;
    if(this.#unit!==undefined){
      if(unit<=this.#unit)return;
      if(unit-this.#unit>4)this.#recent=[];
    }
    this.#unit=unit;
    this.#receipt=receipt;
    this.#recent.push(key);
    if(this.#recent.length>4)this.#recent.shift();
    return this.stalled;
  }
  get stalled(){
    return require('../../../third_party/desktop-feedback/stream.cjs').sameActions(this.#recent);
  }
}

// Independent single-use budgets for ordinary receipts and observed focus
// progress. Never retain a proposed action, coordinates, text or audio.
class ReceiptWatch {
  proposed(id){this.latest=id;this.waiting=this.boundary=this.focus=null}
  focused(id){
    if(id===this.latest)this.focus=id;
  }
  // A cancelled response retires its commands, not the user's completed
  // utterance. Track only the untouched view and the final PCM position.
  speechEnd(ms,revision,early){
    this.waiting=null;
    this.boundary={ms,revision,early};
  }
  speechDue({sentMs,processedMs,revision,fresh,pending}){
    const b=this.boundary;
    if(!b)return false;
    if(revision!==b.revision||sentMs-b.ms>4000){
      this.boundary=null;
      return false;
    }
    // Give a normal first call time to arrive when there was no refusal.
    if(!fresh||pending||processedMs<b.ms||(!b.early&&sentMs-b.ms<2400))return false;
    this.boundary=null;
    return true;
  }
  sent(id,frame,generation,revision=0,review=false,denied=false){
    const focus=this.focus===id;
    const retry=denied&&!this.retryUsed;
    if(frame&&id===this.latest&&(retry||!(focus?this.focusUsed:this.used)))
      this.waiting={id,stamp:frame.stamp,epoch:frame.epoch,generation,revision,focus,review,retry};
  }
  afterSpeech(frame,generation,revision,unit){
    if(this.retryUsed||!this.latest||!frame)return;
    this.sent(this.latest,frame,generation,revision,false,true);
    this.waiting.early=true;
    this.waiting.unit=unit;
  }
  applied(id,unit){
    if(this.waiting?.id===id)this.waiting.unit=unit;
  }
  due(frame,generation,unit,revision=0){
    const w=this.waiting;
    if(!w||w.unit===undefined)return;
    if(!frame||w.generation!==generation||w.revision!==revision||w.stamp!==frame.stamp||w.epoch!==frame.epoch||
        unit-w.unit>7){this.waiting=null;return}
    // A visible click effect or save dispatch warrants earlier review.
    // Share the ordinary reminder budget. Only the model may finish.
    if(unit-w.unit<(w.early?3:w.retry||w.review?1:w.focus?2:3))return;
    if(w.retry){
      this.retryUsed=true;
      // Keep the normal idle fallback only within its original budget.
      if(this.used||w.early)this.waiting=null;
      else {w.retry=false;w.unit=unit}
      return w.id;
    }
    if(w.focus)this.focusUsed=true;
    else this.used=true;
    this.waiting=null;
    return w.id;
  }
}
module.exports={SerialActions,leadMs,ReceiptWatch,DenialLoop,recoverableDenial};
