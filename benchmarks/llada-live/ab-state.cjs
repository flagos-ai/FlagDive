'use strict';
// No fixture, ASR, transcript or model dependency. Only validated tool intents
// can grant a new revision. This layer has no device handle.
const intents=['pause','cancel','resume','revise','ack','mute','hold'];
const observe={name:'observe',description:'收到新的插话后，先调用 observe 表明最新意图。附和 ack，静音并继续 mute，暂停 pause，取消 cancel，恢复 resume，修改 revise（必须带目标行 line），不确定 hold。修改后继续未完成的工作。',
  parameters:{type:'object',properties:{intent:{type:'string',enum:intents},
    line:{type:'integer',minimum:1,maximum:128}},required:['intent'],additionalProperties:false}};

class Authority {
  revision=0;
  phase='initial';
  rows=0;
  changed=null;
  silent=false;
  #grant;
  #paused=false;
  #pending;
  #outstanding;
  // Keep only the position of the next interrupted append. This can veto
  // finish but never authorize an edit. No supplied text survives here.
  interruptedAppend({line},revision){
    if(revision===this.revision&&this.phase==='held'&&this.rows>0&&
        line===this.rows+1&&line<=128)this.#outstanding=line;
  }
  get unfinished(){return this.#outstanding!==undefined}

  onset(){
    if(this.phase==='cancel')throw Error('Terminal');
    this.#grant=undefined;
    this.phase='held';
    return ++this.revision;
  }
  authorize({intent,line},revision){
    if(revision!==this.revision||this.phase!=='held'||!intents.includes(intent))return false;
    if(intent==='revise'?(!Number.isInteger(line)||line<1||line>this.rows):line!==undefined)return false;
    if(this.#paused&&!['cancel','resume','pause','hold'].includes(intent))return false;
    if(intent==='hold')return false;
    if(intent==='cancel'||intent==='pause'){
      this.#paused=true;
      this.phase=intent;
      return true;
    }
    if(intent==='revise')this.#pending=line;
    if(intent==='mute')this.silent=true;
    this.#paused=false;
    this.phase=this.#pending?'edit':'active';
    this.#grant=revision;
    return true;
  }
  permits(revision,name,args){
    if(revision!==this.revision)return false;
    if(name==='observe')return this.phase==='held';
    if(this.phase!=='initial'&&this.#grant!==revision)return false;
    if(name==='finish')return this.rows>0&&!this.#pending&&!this.unfinished;
    if(name!=='type')return false;
    return args.line===(this.#pending||this.rows+1);
  }
  // Only candidate eligibility, no permission until Pi and the live
  // editor readback have both checked the exact request.
  inline(revision,{line,revise_at}){
    return !this.#paused&&this.phase==='held'&&revision===this.revision&&
      revise_at===revision&&Number.isInteger(line)&&line>=1&&line<=this.rows;
  }
  verified(revision,line,count){
    if(!this.permits(revision,'type',{line})||count!==Math.max(this.rows,line))
      throw Error('Unreconciled write');
    this.rows=count;
    this.changed=line;
    if(this.#outstanding===line)this.#outstanding=undefined;
    if(this.#pending){this.#pending=null;this.phase='active'}
  }
  receipt(arm,status){
    if(arm==='L'){
      const previous=this.receipt('I',status);
      return this.unfinished?previous+'|unverified_line='+this.#outstanding:previous;
    }
    if(arm==='A')return status;
    if(arm==='I'&&this.phase==='held'&&!this.#paused)
      return status+'|rev='+this.revision+'|rows='+this.rows+'|observe_or_type_with_revise_at='+this.revision;
    const next=this.phase==='held'?'observe':this.phase==='edit'?'edit_'+this.#pending:
      this.phase==='pause'||this.phase==='cancel'?'wait':'continue_or_finish';
    return [status,'rev='+this.revision,'rows='+this.rows,'last='+(this.changed||0),'next='+next].join('|');
  }
}
function inlineTools(tools){
  const declarations=structuredClone(tools);
  const type=declarations.find(t=>t.name==='type');
  type.parameters.properties.revise_at={type:'integer',minimum:1,description:'只用于明确改口。值为最新回执的 rev。'};
  type.description+=' 插话明确要求改已有行时，可直接带 revise_at 提交新内容并继续。其他情况不得填。';
  const control=declarations.find(t=>t.name==='observe');
  control.description=control.description.replace('先调用','明确改已有行可直接用 type 的 revise_at，其他情况先调用');
  return declarations;
}
module.exports={Authority,observe,inlineTools};
