'use strict';
// A stalled first decision may change the representation of *existing*
// controls once. No action, text, coordinates or IDs survive the handoff.
const contractErrors=new Set([
  'pointer_requires_kind_and_point','pointer_requires_kind_and_target',
  'use_one_normalized_x_y_point','describe_one_visible_target',
  'unsupported_key_choose_another_control','modifier_only_send_complete_shortcut_in_one_key_call',
  'target_unconfirmed'
]);

class OpeningDecision {
  #active=true;
  #reason='idle';
  constructor({replace,match,signal,note}){
    this.replace=replace;
    this.match=match;
    this.signal=signal;
    this.note=note;
  }
  stop(){this.#active=false}
  rejected(status,sent){
    if(sent!==true||!contractErrors.has(status))this.stop();
    else this.#reason=status;
  }
  async renew(actor,view){
    if(!this.#active||view?.type!=='observation'||view.step!==0||!view.jpeg)return;
    this.stop();
    const {signal,match}=this;
    const start=performance.now(),reason=this.#reason;
    const fresh=async phase=>{
      signal.throwIfAborted();
      const same=await match(view.jpeg,phase);
      signal.throwIfAborted();
      this.note('opening.view',{reason,phase,same:same===true});
      return same===true;
    };
    if(!await fresh('before'))return;
    signal.throwIfAborted();
    const settled=actor.receiptFence();
    const stats=await actor.finish(view.jpeg);
    signal.throwIfAborted();
    if(stats.errors!==0||settled()!==true)throw Error('unverified opening receipt');
    if(!await fresh('closed'))return;
    signal.throwIfAborted();
    const next=await this.replace();
    if(!next?.actor||next.actor===actor)throw Error('unchanged opening context');
    if(!await fresh('connected'))return;
    signal.throwIfAborted();
    this.note('opening.ready',{reason,elapsed_ms:Math.round(performance.now()-start)});
    return next;
  }
}
module.exports={OpeningDecision};
