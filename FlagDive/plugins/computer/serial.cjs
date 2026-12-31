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
  constructor({signal,snapshot,note,refuse,execute}){
    Object.assign(this,{signal,snapshot,note,refuse,execute});
  }
  invalidate(){
    this.generation++;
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
  enqueue(id,name,args){
    if(this.signal.aborted)return;
    if(this.queue.length>=3)return this.refuse(id,name,'Queue full');
    const queued=this.running;
    if(queued)this.note('input.queued',{id,name,depth:this.queue.length+1});
    this.queue.push({id,name,args,queued,generation:this.generation,at:performance.now()});
    if(!queued)return this.drain();
  }
  async drain(){
    this.running=true;
    try{
      while(this.queue.length&&!this.signal.aborted){
        const {id,name,args,queued,at,generation}=this.queue.shift();
        const frame=this.snapshot();
        if(queued){
          const age=performance.now()-at;
          const same=frame&&frame.stamp===this.last?.stamp&&frame.epoch===this.last.epoch;
          // Never replay coordinates against a different scene or switch
          // straight back after a preceding click already changed focus.
          const safe=name==='finish'||name==='type'||(name==='key'&&args.key==='ctrl+s')||
            (name==='switch_app'&&this.last?.command.action==='click'&&!this.last.switched);
          if(generation!==this.generation||age>2200||!same||!safe){
            this.invalidate();
            this.refuse(id,name,'Stale dependent action');
            continue;
          }
          this.note('input.resumed',{id,name,wait_ms:Math.round(age)});
        }
        await this.execute(id,name,args,generation);
      }
    }finally{this.running=false;this.queue.length=0}
  }
}
module.exports={SerialActions,leadMs};
