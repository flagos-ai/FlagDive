'use strict';
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {isDeepStrictEqual}=require('node:util');

// One slot for the device and one short-lived waiter. Never hold a second
// mutating request behind the first. An observation is not a write permit.
class Scheduler {
  constructor({task=randomUUID(),generation,signal,ready,note,checkFront,now=performance.now.bind(performance)}){
    Object.assign(this,{task,generation,signal,ready,note,checkFront,now});
  }
  serial=0;
  busy=0;
  tail=Promise.resolve();
  seen=new Set();
  unchanged=0;
  failures=0;
  async run(id,name,dispatch){
    const step=++this.serial;
    const event=(state,extra)=>this.note('scheduler',{task_id:this.task,revision:this.generation,
      step_id:step,action_id:id,name,state,...extra});
    const reject=reason=>{event('rejected',{reason});throw Error(reason)};
    if(this.seen.has(id))return reject('duplicate');
    this.seen.add(id);
    const read=['focus','observe','readback'].includes(name);
    if(this.busy>=2||this.busy&&!read)return reject('busy');
    const previous=this.tail;
    const done=Promise.withResolvers();
    this.tail=done.promise;
    const queued=this.busy++>0;
    const until=this.now()+3500;
    const hold=queued||!this.ready();
    if(hold)event('deferred',{reason:queued?'busy':'input'});
    try{
      await previous;
      this.signal.throwIfAborted();
      if(queued&&this.now()>until)throw Error('Expired deferred action');
      while(!this.ready())await delay(20,undefined,{signal:this.signal});
      if(hold)await this.checkFront();
      this.signal.throwIfAborted();
      if(queued&&this.now()>until)throw Error('Expired deferred action');
      event('dispatch');
      const result=await dispatch();
      this.signal.throwIfAborted();
      this.failures=0;
      if(read){
        const sample=[result.target,result.front,result.elements];
        this.unchanged=isDeepStrictEqual(sample,this.sample)?this.unchanged+1:0;
        this.sample=structuredClone(sample);
      }else this.unchanged=0;
      event('confirmed');
      return result;
    }catch(e){
      if(!this.signal.aborted)this.failures++;
      event(this.signal.aborted?'cancelled':'failed');
      throw e;
    }finally{this.busy--;done.resolve()}
  }
  get stalled(){return this.unchanged>=2||this.failures>=2}
}
module.exports={Scheduler};
