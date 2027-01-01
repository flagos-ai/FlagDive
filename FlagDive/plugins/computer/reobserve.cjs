'use strict';

// A changed view revokes all input. A new, standalone model wait can
// acquire another observation. No old payload, point or call is retained.
class Reobserve {
  #mismatch;
  #spent=false;
  #pending;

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
  fence(step){
    if(!this.#pending)return;
    const pending=this.#pending;
    if(step!==pending.step)throw Error('Missing refreshed observation');
    return ()=>{
      const ready=pending.settled();
      if(ready===true)this.#pending=undefined;
      return ready;
    };
  }
}
module.exports={Reobserve};
