// SPDX-License-Identifier: Apache-2.0
// Modified for FlagDive. See NOTICE and README.md for upstream sources.
'use strict';

// LivePilot Recovery.record/avoid. Scope a block to the observed starting
// state. Visiting the same app with different contents is new evidence.
class Recovery {
  attempts=[];
  blocked=[];
  avoids(before,key){return this.blocked.some(b=>b.before===before&&b.key===key)}
  record(before,key,after){
    const repeated=this.attempts.some(a=>a.before===before&&a.key===key&&a.after===after);
    this.attempts.push({before,key,after});
    if(this.attempts.length>12)this.attempts.shift();
    if(repeated&&!this.avoids(before,key)){
      this.blocked.push({before,key});
      if(this.blocked.length>16)this.blocked.shift();
    }
    return repeated;
  }
}

// SkydiveLight ActionFeedback.note/acknowledge/_trim, with one serial Pi
// executor. Associate each offered snapshot with the exact Realtime call.
class ActionFeedback {
  version=0;
  seen=0;
  notes=[];
  offered=new Map();
  offer(id,status){
    const version=++this.version;
    this.offered.set(id,version);
    this.notes.push({version,status});
    this.trim();
    return {version,recent:this.notes.map(n=>n.status)};
  }
  acknowledge(id){
    const version=this.offered.get(id);
    if(!version)return;
    this.offered.delete(id);
    this.seen=Math.max(this.seen,Math.min(version,this.version));
    this.trim();
    return version;
  }
  trim(){
    const end=this.notes.length-3;
    this.notes=this.notes.filter((n,i)=>i>=end||n.version>this.seen);
  }
}
// SkydiveLight ActionFeedback.report, adapted to Realtime's unit boundary
// and existing call ledger. An action is still dispatched immediately.
// Only a claim of completion needs a closed, unambiguous batch. A receipt
// arriving later cannot retroactively inform an earlier model decision.
class FinishReview {
  count=0;
  plainFinishes=0;
  // Pending dispatches retain only their unit's revocation marker. A late
  // finish can invalidate an unsubmitted lookup without delaying first input.
  batch={};
  malformed(){this.count++}
  offer(call,ledger){
    this.count++;
    if(call.name==='finish'&&call.visible===true&&call.args&&
       typeof call.args==='object'&&!Array.isArray(call.args)&&Object.keys(call.args).length===0)
      this.plainFinishes++;
    if(this.claim)return 'conflicting_actions';
    if(call.name!=='finish')return;
    if(this.count>1)this.batch.conflict=true;
    this.claim=call;
    for(const [id,state] of ledger){
      if(id!==call.id&&state!=='applied'&&state!=='unconfirmed'){
        this.pending=true;
        break;
      }
    }
    return 'defer';
  }
  invalidate(){if(this.claim)this.cancelled=true}
  close(){
    const {claim,count,pending,cancelled,plainFinishes}=this;
    this.batch={};
    this.count=this.plainFinishes=0;
    this.claim=undefined;
    this.pending=this.cancelled=false;
    if(!claim)return;
    const reason=cancelled?'stale':count!==1?'conflicting_actions':pending?'receipt_pending':undefined;
    // Duplicates still have no input or completion authority. Distinguish
    // a purely repeated claim from a conflict with a real proposed action.
    if(!cancelled&&!pending&&count>1&&plainFinishes===count)
      return {...claim,reason,repeated:count};
    return {...claim,reason};
  }
}
module.exports={Recovery,ActionFeedback,FinishReview};
