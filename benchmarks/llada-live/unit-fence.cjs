'use strict';
// One slot. Only an inline correction whose revision was delivered in a
// consumed, post-quiet denial can wait for the remainder of that same unit.
// No replay across a missing acknowledgment or a new speech boundary.
class UnitFence {
  #issued;
  #applied;
  #pending;
  constructor(note){this.note=note}
  get busy(){return !!this.#pending}
  issued(id,revision,at){
    this.#issued={id,revision,at};
    this.#applied=undefined;
  }
  applied(id,unit_id){
    const match=/^unit_(\d+)$/.exec(unit_id);
    if(match&&this.#issued?.id===id){
      this.#applied={...this.#issued,unit:Number(match[1])};
      this.#issued=undefined;
    }
  }
  wait(call,{revision,unit,at,now}){
    const proof=this.#applied;
    if(this.busy||!proof||proof.revision!==revision||proof.at!==at||
       proof.unit!==unit||unit*1000>=at||(unit+1)*1000<at||
       call.name!=='type'||call.args.revise_at!==revision||call.id===proof.id)return false;
    this.#pending={call,proof,now};
    this.#applied=undefined;
    this.note('await.unit',{id:call.id,proof:proof.id,revision,unit,at});
    return true;
  }
  finish(event,current){
    const p=this.#pending;
    if(!p)return;
    this.#pending=undefined;
    const {proof,call,now}=p;
    const ok=current.ready&&current.revision===proof.revision&&current.at===proof.at&&
      event?.index===proof.unit&&event.unit_id==='unit_'+proof.unit&&
      event.start_ms===proof.unit*1000&&current.now>=now&&current.now-now<=1250;
    this.note('unit.fence',{id:call.id,proof:proof.id,revision:proof.revision,unit:proof.unit,
      ok:!!ok,unit_id:event?.unit_id,start_ms:event?.start_ms,index:event?.index});
    return {call,ok:!!ok};
  }
  retire(){
    this.#issued=this.#applied=undefined;
    return this.finish(null,{ready:false});
  }
}
module.exports={UnitFence};
