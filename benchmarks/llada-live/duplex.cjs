'use strict';

const {randomUUID}=require('node:crypto');
const {TaskState}=require('../../FlagDive/solo/task-state.cjs');
const {Generations}=require('../../FlagDive/solo/turns.cjs');
const {Receipts}=require('../../FlagDive/solo/receipts.cjs');

const stopped=new Set(['【停止】','停止','停止操作','停止当前操作','Stop','Cancel']);
const isStop=goal=>stopped.has(goal.replace(/^[ 。.!！]+|[ 。.!！]+$/gu,''));

// This adapter accepts structured decisions, never a transcription or a
// partial tool argument. The caller binds a single authorized task at creation.
// VAD temporarily gates new admissions. Only a decision can end this hold.
class Duplex {
  #task; #driver; #runtime; #model; #note; #playback;
  #hold=null; #work=null; #revision=0; #muted=false;
  #lastSeq=-1; #effects=new Map(); #confirmed=false; #closed=false;
  #turns=new Generations();

  static async create({taskId=randomUUID(),model,plan,driver,plugin,note=()=>{},playback}){
    const {createRuntime}=await import('../../FlagDive/pi/runtime.mjs');
    const runtime=createRuntime({plugins:[plugin],note});
    return new Duplex({taskId,model,plan,driver,runtime,note,playback});
  }
  constructor({taskId,model,plan,driver,runtime,note,playback}){
    if(!model||!driver||!playback||!runtime)throw Error('Missing task binding');
    this.#task=new TaskState({taskId,plan,turns:this.#turns});
    this.#driver=driver;
    this.#runtime=runtime;
    this.#model=model;
    this.#note=note;
    this.#playback=playback;
  }
  view(){
    const s=this.#task.snapshot();
    return {...s,held:!!this.#hold,muted:this.#muted,verified:this.#confirmed,
      revision:this.#revision,serial:s.generation,closed:this.#closed};
  }
  #log(event,data={}){
    const {task_id,revision}=this.view();
    this.#note(event,{...data,task_id,revision});
  }
  #assert(ticket){
    if(!ticket||ticket!==this.#hold||ticket.signal.aborted||this.#closed)
      throw Error('Expired decision');
  }
  // No epoch or model-generated sequence number can recreate a ticket.
  begin(){
    if(this.#closed||this.#task.snapshot().status==='cancelled')throw Error('Task closed');
    const prev=this.#hold;
    const control=new AbortController();
    const {task_id}=this.view();
    const ticket=Object.freeze({task_id,revision:this.#revision,signal:control.signal,
      retire:()=>control.abort()});
    this.#hold=ticket;
    prev?.retire();
    this.#log('admission.held');
    return ticket;
  }
  // The output epoch and task revision intentionally have different lifetimes.
  stopAudio(){
    this.#muted=true;
    this.#playback.clear();
    this.#log('playback.clear');
  }
  #retire(cancel=false){
    ++this.#revision;
    if(cancel)this.#task.cancel();else this.#task.pause();
    this.#playback.clear();
    this.#log(cancel?'task.cancelled':'task.paused');
  }
  cancel(){
    if(this.#closed)return;
    this.#closed=true;
    const hold=this.#hold;
    this.#hold=null;
    hold?.retire();
    this.#retire(true);
  }
  async resolve(ticket,decision){
    this.#assert(ticket);
    const {kind}=decision;
    if(kind==='cancel'){this.cancel();return this.view()}
    if(kind==='ack'||kind==='silence'||kind==='query'){
      if(kind==='silence')this.stopAudio();
      this.#hold=null;
      this.#log('intent.'+kind);
      return this.view();
    }
    if(!['pause','resume','revise','append'].includes(kind))throw Error('Unknown semantic decision');
    if(kind==='resume'&&this.#task.snapshot().status!=='paused')throw Error('No paused task');
    if(kind!=='resume')this.#retire();
    if(kind!=='pause'){
      if(this.#work)await this.#work.catch(()=>{});
      this.#assert(ticket);
      const {generation,confirmed}=this.#task.snapshot();
      // A correction of an existing object inserts a new operation before
      // the untouched suffix. An edit of pending work may replace a range.
      await this.#task.control({generation,kind,authorized:true,
        from:decision.from??confirmed,remove:decision.remove??0,steps:decision.steps,
        readback:async(step,ctx)=>{
          this.#assert(ticket);
          const status=await this.#driver.readback(step,ctx);
          this.#assert(ticket);
          if(status==='confirmed')this.#effects.set(ctx.index,step);
          return status;
        }});
    }
    this.#assert(ticket);
    this.#hold=null;
    this.#log('intent.'+kind);
    return this.view();
  }
  // Only validated, closed delegations enter the planner. An old inference
  // may resolve despite abort, so check identity again after await.
  async delegate(request,decide){
    if(!request)return null;
    const {seq,goals}=request;
    if(!Number.isSafeInteger(seq)||seq<0||!Array.isArray(goals)||!goals.length||
       goals.some(g=>typeof g!=='string'||!g.trim()))throw Error('Invalid delegation');
    if(seq<=this.#lastSeq)return null;
    this.#lastSeq=seq;
    const ticket=this.begin();
    if(goals.some(isStop))return this.resolve(ticket,{kind:'cancel'});
    this.#log('delegate.start',{seq,count:goals.length});
    const decision=await decide(Object.freeze([...goals]),ticket,this.view());
    this.#assert(ticket);
    return this.resolve(ticket,decision);
  }
  async step(binding){
    const {task_id,revision,generation,next:index,steps}=this.view();
    if(this.#closed||this.#hold||this.#work||index===null||binding?.task_id!==task_id||
      binding.revision!==revision||binding.step_id!==steps[index].step_id)throw Error('No admission');
    const guard=()=>{
      this.#turns.guard(generation);
      if(this.#closed||revision!==this.#revision)throw Error('Retired action');
    };
    const queue=new Receipts({task:task_id,driver:this.#driver,guard,note:(type,data)=>this.#log(type,data)});
    queue.generation=generation;
    const run=this.#task.run({generation,index,queue,execute:async(step,ctx)=>{
      const id=task_id+'/'+revision+'/'+steps[index].step_id;
      return this.#runtime.dispatch({id,model:this.#model,name:step.kind,args:step.args,
        signal:ctx.signal,execute:args=>{
          // The driver must call check() at its last synchronous write
          // boundary too, including after any application-side preflight.
          const check=()=>{
            guard();ctx.guard();
            if(this.#hold)throw Error('Speech pending');
          };
          check();
          return this.#driver.issue({kind:step.kind,args},{...ctx,check,id,task_id,revision});
        }});
    },verify:async(step,receipt,ctx)=>{
      const ok=await this.#driver.verify(step,receipt,ctx);
      guard();
      if(ok===true)this.#effects.set(index,step);
      return ok;
    }});
    this.#work=run;
    try{
      await run;
      guard();
      this.#log('step.verified',{index,step_id:steps[index].step_id});
      return this.view();
    }catch(error){
      // TaskState pauses on unknown effects, including lost receipts.
      if(revision===this.#revision&&generation!==this.#task.generation)++this.#revision;
      throw error;
    }finally{if(this.#work===run)this.#work=null}
  }
  async confirm(){
    const {status,revision,confirmed}=this.view();
    if(status!=='complete'||this.#hold||this.#work||this.#closed||this.#confirmed||
       this.#effects.size!==confirmed)throw Error('Completion unavailable');
    if(await this.#driver.finalCheck(structuredClone([...this.#effects.values()]))!==true)
      throw Error('Final readback failed');
    if(this.#hold||revision!==this.#revision||this.#confirmed||this.#closed)
      throw Error('Late confirmation');
    this.#confirmed=true;
    this.#closed=true;
    this.#log('task.verified');
    if(!this.#muted)this.#playback.confirm({task_id:this.view().task_id,revision});
    return this.view();
  }
}

function nextBinding(view){
  return {task_id:view.task_id,revision:view.revision,step_id:view.steps[view.next]?.step_id};
}
module.exports={Duplex,nextBinding,isStop};
