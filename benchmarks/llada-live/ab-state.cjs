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
    if(name==='finish')return this.rows>0&&!this.#pending;
    if(name!=='type')return false;
    return args.line===(this.#pending||this.rows+1);
  }
  verified(revision,line,count){
    if(!this.permits(revision,'type',{line})||count!==Math.max(this.rows,line))
      throw Error('Unreconciled write');
    this.rows=count;
    this.changed=line;
    if(this.#pending){this.#pending=null;this.phase='active'}
  }
  receipt(arm,status){
    if(arm==='A')return status;
    const next=this.phase==='held'?'observe':this.phase==='edit'?'edit_'+this.#pending:
      this.phase==='pause'||this.phase==='cancel'?'wait':'continue_or_finish';
    return [status,'rev='+this.revision,'rows='+this.rows,'last='+(this.changed||0),'next='+next].join('|');
  }
}
module.exports={Authority,observe};
