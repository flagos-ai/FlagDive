'use strict';
const {Generations}=require('./turns.cjs');
const {randomUUID}=require('node:crypto');

function pending(plan){
  if(!Array.isArray(plan)||!plan.length)throw Error('Expected a nonempty plan');
  return Array.from(plan,step=>{
    if(typeof step?.kind!=='string'||!step.kind.trim())throw Error('Missing action kind');
    return {step:structuredClone(step),state:'pending',id:randomUUID()};
  });
}

// One ordered model plan. The host validates the actions and owns all device
// I/O. Only its independent verify/readback callbacks can confirm an effect.
class TaskState {
  #turns;
  #steps;
  #confirmed=0;
  #status='active';
  #busy=false;
  #queue;
  #resumeAfterEdit;

  #id;
  constructor({plan,turns=new Generations(),taskId=randomUUID(),resumeAfterEdit=true}){
    this.#id=taskId;
    this.#resumeAfterEdit=resumeAfterEdit;
    this.#steps=pending(plan);
    this.#turns=turns;
    turns.current.signal.addEventListener('abort',this.#retire,{once:true});
  }
  get generation(){return this.#turns.id}
  // Host-only plan inspection. Keep action arguments out of public snapshots.
  stepAt(index){return structuredClone(this.#steps[index]?.step)}
  snapshot(){
    const status=this.#status;
    return {task_id:this.#id,revision:this.generation,generation:this.generation,status,confirmed:this.#confirmed,
      next:status==='active'&&!this.#busy?this.#confirmed:null,
      steps:this.#steps.map(({step,state,id},index)=>({index,step_id:id,kind:step.kind,state}))};
  }
  #retire=()=>{
    if(this.#status==='active')this.#status='paused';
    const current=this.#steps[this.#confirmed];
    if(current?.state==='executing')current.state='unknown';
    const queue=this.#queue;
    this.#queue=null;
    if(queue&&!queue.cancelled)queue.invalidate(this.#status);
  };
  #stop(status){
    if(this.#status==='cancelled'||this.#status==='complete')return;
    if(this.#status!=='takeover'||status==='cancelled')this.#status=status;
    this.#turns.next(status);
  }
  pause(){this.#stop('paused')}
  takeover(){this.#stop('takeover')}
  cancel(){this.#stop('cancelled')}
  #advance(){
    this.#steps[this.#confirmed++].state='confirmed';
    if(this.#confirmed===this.#steps.length){
      this.#status='complete';
      this.#turns.current.signal.removeEventListener('abort',this.#retire);
      this.#queue=null;
    }
  }

  // Only a validated semantic decision may enter here. A question neither
  // cancels a task nor resumes a paused writer. Revisions replace pending
  // steps only. Editing a confirmed object requires a new explicit action.
  async control({kind,generation,authorized,readback,steps,from,remove}){
    this.#turns.guard(generation);
    if(kind==='query')return this.snapshot();
    if(kind==='pause'||kind==='cancel'){
      if(kind==='pause')this.pause();else this.cancel();
      return this.snapshot();
    }
    if(kind==='resume')return this.resume({generation,authorized,readback});
    if(!['revise','append'].includes(kind)||authorized!==true||this.#status!=='paused'||this.#busy)
      throw Error('Cannot change plan');
    const added=pending(steps);
    const index=kind==='append'?this.#steps.length:from;
    const count=kind==='append'?0:remove;
    if(!Number.isSafeInteger(index)||!Number.isSafeInteger(count)||count<0||
       index<this.#confirmed||index+count>this.#steps.length)
      throw Error('Invalid pending range');
    return this.#reconcile({generation,authorized,readback},()=>{
      if(index<this.#confirmed)throw Error('Reconciled step cannot be replaced');
      this.#steps.splice(index,count,...added);
    });
  }

  // Bind both generation and index before enqueueing. An old command cannot
  // accidentally advance the next step, even inside the same generation.
  async run({generation,index,queue,execute,verify}){
    this.#turns.guard(generation);
    if(this.#busy||this.#status!=='active'||index!==this.#confirmed)throw Error('Step unavailable');
    if(queue?.generation!==generation||queue.cancelled||typeof queue.dispatch!=='function'||
       typeof queue.invalidate!=='function'||typeof execute!=='function'||typeof verify!=='function')
      throw Error('Expected current queue, executor and verifier');
    const entry=this.#steps[index],signal=this.#turns.current.signal;
    let verified=false;
    this.#busy=true;
    this.#queue=queue;
    try{
      const result=await queue.dispatch(entry.step.kind,index,async(frame,transition,active)=>{
        const guard=()=>{
          this.#turns.guard(generation);
          if(index!==this.#confirmed||!this.#busy)throw Error('Expired step');
          active();
        };
        const ctx={generation,index,signal,frame,guard};
        guard();
        if(entry.state!=='pending')throw Error('Step already submitted');
        entry.state='executing';
        const reply=await execute(structuredClone(entry.step),ctx);
        guard();
        entry.receipt=structuredClone(reply);
        transition('readback');
        guard();
        if(await verify(structuredClone(entry.step),reply,ctx)!==true)throw Error('Effect not verified');
        guard();
        verified=true;
        return reply;
      });
      this.#turns.guard(generation);
      if(!verified)throw Error('Missing independent verification');
      this.#advance();
      queue.confirmed=this.#confirmed;
      return result;
    }catch(error){
      if(generation===this.generation)this.pause();
      throw error;
    }finally{this.#busy=false}
  }

  // Wait for the old executor to settle first. 'absent' means the native
  // operation definitively did not take effect, never a missing or stale frame.
  // Recovery itself is read-only. A later run must explicitly select the step.
  async resume(options){return this.#reconcile(options)}
  async #reconcile({generation,authorized,readback},amend){
    this.#turns.guard(generation);
    if(this.#busy||!['paused','takeover'].includes(this.#status))throw Error('Cannot resume');
    if(authorized!==true||typeof readback!=='function')throw Error('Resume requires authorization and readback');
    this.#busy=true;
    const signal=this.#turns.current.signal;
    try{
      for(const [index,{step,state,receipt}] of this.#steps.entries()){
        if(state==='pending')break;
        const result=await readback(structuredClone(step),{
          generation,index,state,signal,receipt:structuredClone(receipt)});
        this.#turns.guard(generation);
        if(state==='confirmed'&&result!=='confirmed')throw Error('Previously confirmed effect changed');
        if(state==='unknown'){
          if(result==='confirmed')this.#advance();
          else if(result==='absent'){
            this.#steps[index].state='pending';
            delete this.#steps[index].receipt;
          }
          else throw Error('Effect still unknown');
        }
      }
      if(amend){
        amend();
        if(this.#confirmed<this.#steps.length)this.#status='paused';
      }
      // Legacy voice commands authorize the edit and continuation together.
      // Shared agent plans require a separate resume with the new revision.
      if(this.#status!=='complete'&&(!amend||this.#resumeAfterEdit)){
        this.#status='active';
        signal.addEventListener('abort',this.#retire,{once:true});
      }
    }finally{this.#busy=false}
    return this.snapshot();
  }
}
module.exports={TaskState};
