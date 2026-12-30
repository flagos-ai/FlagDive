'use strict';

// This guard is local to one disposable-document task. It cannot issue
// keyboard events, infer a value from a transcript or invoke another model.
const writers=new Set(['save_text','save_table','calculate_and_save']);

class DocumentTask {
  constructor(report=()=>{}){
    this.report=report;
    this.phase='listening';
    this.spoke=false;
    this.recoveries=0;
    this.ids=new Set();
  }
  get terminal(){return this.phase==='failed'||this.phase==='complete'}
  get canAct(){return !this.terminal&&!this.active&&!this.writeId}
  move(phase,ms,reason){
    if(this.terminal||this.phase===phase)return;
    this.phase=phase;
    this.reason=reason;
    this.report({phase,at_ms:ms,reason,recoveries:this.recoveries});
  }
  begin(id,name,ms){
    if(!this.canAct||this.ids.has(id))return false;
    this.ids.add(id);
    this.active={id,name};
    this.move('executing',ms);
    return true;
  }
  observe({event,ms,id,result,keys}){
    if(this.terminal)return;
    switch(event){
      case 'voice_fed':
        if(this.ended===undefined)this.ended=ms;
        if(!this.active&&!this.writeId)this.move('awaiting_action',ms);
        break;
      case 'text':
        this.spoke=true; // Speech never counts as a tool receipt.
        break;
      case 'reminder_start':
        if(!this.canAct||this.ended===undefined||this.recoveries)return;
        this.recoveries++;
        this.move('recovering',ms,this.spoke?'speech_without_write':'no_write');
        break;
      case 'typed':
        if(this.ended===undefined||this.writeId||!writers.has(this.active?.name))
          return this.move('failed',ms,'unexpected_write');
        this.writeId=this.active.id;
        this.move('verifying_file',ms);
        break;
      case 'key':
        if(keys==='cmd+s'&&this.writeId&&this.active?.id===this.writeId)this.saveCommand=true;
        break;
      case 'save_verified':
        if(!this.saveCommand||!this.writeId||this.active?.id!==this.writeId)
          return this.move('failed',ms,'unmatched_verification');
        this.verified=true;
        break;
      case 'tool_result':
        if(this.active?.id!==id)return;
        this.active=null;
        if(id===this.writeId){
          if(!this.verified||!result?.ok)return this.move('failed',ms,'unverified_write');
          this.resultAt=ms;
          this.move('awaiting_receipt',ms);
        }else this.move(this.ended===undefined?'listening':'awaiting_action',ms);
        break;
      case 'tool.applied':
        if(this.phase==='awaiting_receipt'&&id===this.writeId)this.move('complete',ms);
        break;
      case 'action_error': case 'failure': case 'stop':
        this.move('failed',ms,event);
        break;
      case 'session.done':
        this.move('failed',ms,'session_ended_without_verification');
        break;
    }
  }
  tick(ms,busy=false){
    if(this.terminal||busy||this.active||this.ended===undefined)return;
    if(this.writeId){
      if(this.resultAt!==undefined&&ms-this.resultAt>=8000)this.move('failed',ms,'missing_receipt');
      return;
    }
    // One existing voice reminder at +4.2 s is the only retry. Invalid
    // or unrelated calls must not reset this bound or trigger a local write.
    if(ms-this.ended>=18000)
      this.move('failed',ms,this.spoke?'speech_without_write':'no_write');
  }
}
module.exports={DocumentTask};
