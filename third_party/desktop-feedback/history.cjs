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
module.exports={Recovery,ActionFeedback};
