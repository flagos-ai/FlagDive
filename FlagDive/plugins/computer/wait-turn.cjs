'use strict';

// Evidence for a serial, one-action operator. The caller owns the transport,
// view checks and retry budget. Nothing here can authorize or replay input.
class WaitTurn {
  #pending=new Set();
  #calls=[];
  #late=false;
  #previous;

  observe(type,{id,name,result}){
    if(type==='tool.applied')this.#pending.delete(id);
    if(type==='tool_call'||type==='argument.rejected'){
      // Freeze this at the first proposal, not at the end of decoding.
      if(!this.#calls.length)this.#late=this.#pending.size!==0;
      this.#pending.add(id);
      this.#calls.push({id,name:type==='tool_call'?name:null});
    }
    if(type==='tool_result'&&this.#previous){
      const prev=this.#previous;
      if(prev.id===id&&result.posted===true&&result.action==='wait'&&result.status==='screen_unchanged')
        prev.unchanged=true;
      if(result.posted===false&&result.status==='one_action_per_step')prev.denied.delete(id);
    }
  }

  end(view){
    const [first,...tail]=this.#calls,prev=this.#previous;
    const mixed=first?.name==='wait'&&tail.length>0&&
      tail.every(c=>c.name&&!['finish','fail'].includes(c.name))&&tail.some(c=>c.name!=='wait');
    const repeat=!!(mixed&&prev?.unchanged&&!prev.denied.size&&prev.view===view&&!this.#late);
    this.#previous=mixed?{id:first.id,denied:new Set(tail.map(c=>c.id)),view}:undefined;
    this.#calls=[];
    return {mixed,repeat,late:!!first&&this.#late};
  }
}
module.exports={WaitTurn};
