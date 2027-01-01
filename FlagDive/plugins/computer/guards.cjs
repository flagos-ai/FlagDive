'use strict';
const {resolve}=require('../../../third_party/desktop-feedback/guard.cjs');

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

class DecisionGuard {
  #reminded=false;
  #retried=false;
  #refusal;
  get canRetry(){return !this.#retried}
  rejected(generation){this.#refusal=generation}
  posted(){this.#refusal=undefined}
  // No action payload or call ID is retained. A blocked hint spends
  // neither budget. Changing generation invalidates the refusal only.
  request(generation,{idle,cycle},snapshot){
    const retry=this.canRetry&&this.#refusal===generation;
    const remind=idle&&!this.#reminded;
    if(!remind&&!(retry&&(cycle||idle)))return;
    const result=resolve([
      ...barriers(snapshot()),
      retry&&{action:'inject',owner:'recovery',category:'decision',reason:'retry'},
      remind&&{action:'inject',owner:'idle',category:'decision',reason:'remind'}
    ]);
    if(result.action!=='inject')return;
    const {reason,owner}=result.hints[0];
    if(reason==='retry')this.#retried=true;
    else this.#reminded=true;
    return {type:'rtc.'+reason,owner,retry:reason==='retry'};
  }
}
module.exports={barriers,DecisionGuard};
