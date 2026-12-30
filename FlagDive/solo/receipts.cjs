'use strict';
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');

// The desktop side owns one queue per generation. A model batch is never a
// license to replay the whole sequence after an ambiguous application reply.
class Receipts {
  constructor({guard,note,driver,clock=()=>performance.now(),task=randomUUID(),reacquireMs=0}){
    Object.assign(this,{guard,note,driver,clock,task,reacquireMs});
    this.generation=1;
    this.serial=0;
    this.confirmed=0;
    this.reconciled=0;
    this.current=null;
    this.deadline=clock()+48000;
  }
  invalidate(reason){
    this.generation++;
    this.cancelled=reason;
    this.note('queue.cancelled',{reason,confirmed:this.confirmed,generation:this.generation});
  }
  assertActive(){
    this.guard();
    if(this.cancelled)throw Error(this.cancelled);
    if(this.clock()>=this.deadline)throw Error('Task deadline reached');
  }
  async dispatch(kind,index,fn){
    this.assertActive();
    if(this.current)throw Error('An operation is already in flight');
    const action=this.current={kind,index,task_id:this.task,action_id:++this.serial,generation:this.generation,
      window_id:this.driver.windowId,deadline_ms:Date.now()+Math.round(this.deadline-this.clock())};
    let phase='pending';
    const transition=(state,extra={})=>{
      phase=state;
      this.note('action',{...action,state,confirmed:this.confirmed,...extra});
    };
    try{
      transition('pending');
      const window=await this.driver.check();
      if(action.window_id!==window?.window_id)throw Error('Window changed');
      let until=this.clock()+800,rechecking=false;
      let mark=this.driver.mark();
      while(!mark||this.clock()-mark.captured>450||mark.app!==this.driver.app){
        this.assertActive();
        if(this.clock()>=until){
          if(rechecking||!this.reacquireMs)throw Error('Missing fresh app frame');
          rechecking=true;
          this.note('frame.wait',{kind,index});
          until+=this.reacquireMs;
        }
        await delay(25);
        mark=this.driver.mark();
      }
      if(rechecking){
        this.assertActive();
        const latest=await this.driver.check();
        if(action.window_id!==latest?.window_id)throw Error('Window changed');
        mark=this.driver.mark();
        if(!mark||this.clock()-mark.captured>450||mark.app!==this.driver.app)
          throw Error('Missing fresh app frame');
        this.note('frame.recovered',{kind,index,frame_id:mark.id});
      }
      this.assertActive();
      action.frame_id=mark.id;
      transition('submitted');
      const value=await fn(mark,transition,()=>this.assertActive());
      this.assertActive();
      transition('verified');
      return value;
    }catch(e){
      const state=phase==='submitted'?'unknown':phase==='pending'?'cancelled':'partial';
      transition(state,{reason:e.message});
      throw e;
    }finally{this.current=null}
  }
}
module.exports={Receipts};
