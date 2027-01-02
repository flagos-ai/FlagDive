'use strict';

// An observation unit has no write authority. Count all proposals, even
// those rejected by the transport before onCall. Keep no arguments.
class ObservationWindow {
  #wait;
  #invalid=false;
  #settled;
  constructor(settled){this.#settled=settled}
  event(type,data){
    if(type==='argument.rejected'||(type==='wire'&&data.kind==='response.done'&&
        ['cancelled','failed','incomplete'].includes(data.status)))this.#invalid=true;
    if(type!=='tool_call')return;
    if(data.name==='fail'||this.#settled()!==true)this.#invalid=true;
    if(data.name==='wait'){
      if(this.#wait||Object.keys(data.args).length)this.#invalid=true;
      this.#wait=data.id;
    }
  }
  allows(id){return !this.#invalid&&!!id&&id===this.#wait}
}

// A changed view revokes all input. Only a fresh, explicit model wait
// can acquire another observation. No old payload or point is retained.
class Reobserve {
  #mismatch;
  #spent=false;
  #pending;
  #readOnly;

  constructor({readOnly=false}={}){this.#readOnly=readOnly===true}
  window(settled){
    if(this.#spent&&this.#readOnly){
      this.#readOnly=false;
      return new ObservationWindow(settled);
    }
  }

  get available(){return !this.#spent}
  compared(step,same){
    if(typeof same!=='boolean')throw Error('Missing live view verdict');
    if(this.available)this.#mismatch=same?undefined:step;
    return same;
  }
  claim(step){
    if(!this.available||this.#mismatch!==step||!Number.isSafeInteger(step))return false;
    this.#spent=true;
    return true;
  }
  // The wait has its own receipt. A later decision can only act once
  // that receipt was applied on the connection which sent it.
  observe(step,settled){
    this.#pending={step,settled};
  }
  // A receipt arriving later in the unit cannot inform an earlier call.
  proposal(){
    if(this.#pending&&this.#pending.settled()!==true)this.#pending.early=true;
  }
  fence(step){
    if(!this.#pending)return;
    const pending=this.#pending;
    if(step!==pending.step)throw Error('Missing refreshed observation');
    return ()=>{
      const ready=pending.early?false:pending.settled();
      if(ready===true)this.#pending=undefined;
      return ready;
    };
  }
}
module.exports={Reobserve};
