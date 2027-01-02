'use strict';
const {LiveWire}=require('./wire.cjs');
const PROFILE='flagdive-split/1';
const names=new Map([['附和','ack'],['静音继续','mute'],['取消','cancel'],
  ['暂停','pause'],['修改','revise'],['待确认','hold']]);

// An initial utterance and bounded follow-ups. Only an independently
// closed control delegation can re-authorize a pending desktop goal.
class SplitTurn {
  #goal=new LiveWire({web:false});
  #ctrl=new LiveWire({web:false});
  #action;
  #permission;
  #boundary;
  #intent;
  #retired=false;
  #last=-1;
  #issued=false;
  #issuedOnce=false;
  #paused=false;
  #allowResume;
  #afterSave;
  #restoring=false;
  #endpoint;
  #context;
  #aligned;
  #shift=0;
  #feedback;
  #resolve;
  #pending;
  #amend;
  #patch;
  #turns=0;
  #clarify;
  #asked=false;
  constructor(emit,feedback=false,route=false,context=false,aligned=false,amend=false,allowResume=false,afterSave=false,clarify=false){
    if(clarify&&!afterSave)throw Error("Clarification requires a saved-task pause");
    this.#clarify=clarify;
    if(afterSave&&!allowResume)throw Error("Missing pause guard");
    this.#afterSave=afterSave;
    if(allowResume&&!amend)throw Error('Resume requires revision guards');
    this.#allowResume=allowResume;
    if(amend&&!(feedback&&route&&aligned&&!context))throw Error('Missing amendment proof');
    this.#amend=amend;
    this.#aligned=aligned;
    this.#context=context;
    this.#resolve=route&&feedback;
    this.#feedback=feedback;
    this.emit=emit;
    for(const w of [this.#goal,this.#ctrl])w.receive({type:'ready',chunk_ms:400,sample_rate:16000});
  }
  get held(){return this.#boundary!==undefined&&!this.#intent}
  get paused(){return this.#paused}
  get muted(){return this.#retired||this.#paused||this.held||!!this.#patch||this.#intent==='mute'||this.#intent==='carry'}
  current(ticket){return !!ticket&&!this.#paused&&!this.#retired&&!this.held&&ticket===this.#permission}
  boundary(seq,offset){
    if(this.#retired||this.#turns>=4||this.#boundary!==undefined&&
        !(this.#amend&&(this.#issued||this.#paused)&&this.#intent&&!this.#pending)||!Number.isSafeInteger(seq)||seq<=this.#last||
        !Number.isInteger(offset)||offset<(this.#aligned&&seq?-320:0)||offset>=6400||this.#aligned&&offset%320)throw Error('Unbound boundary');
    if(this.#aligned)this.#shift=(6400-offset)%6400;
    this.#turns++;
    this.#restoring=false;
    this.#endpoint=undefined;
    this.#intent=undefined;
    this.#boundary=seq;
    this.#permission=null;
    this.#issued=false;
    return {type:'boundary',seq,offset};
  }
  quiet(seq,offset){
    if(!this.#feedback||this.#endpoint!==undefined||this.#boundary===undefined||
      !Number.isSafeInteger(seq)||seq<this.#boundary||seq<=this.#last)throw Error('Stale endpoint');
    if(this.#aligned){
      if(!Number.isInteger(offset)||offset<0||offset>=6400||offset%320)throw Error('Invalid quiet sample');
      this.#endpoint=seq+Math.floor((this.#shift+offset)/6400);
      return {type:'quiet',seq,offset};
    }
    this.#endpoint=seq;
    return {type:'quiet',seq};
  }
  get original(){return this.#action?.goals[0]}
  get endpoint(){return this.#endpoint}
  consume({seq,lanes}){
    if(seq!==this.#last+1||!lanes||typeof lanes!=='object')throw Error('Missing split channel');
    this.#last=seq;
    if(this.#retired)return;
    for(const key of ['goal','control']){
      const event=lanes[key];
      if(!event)continue;
      if(key==='control'&&(this.#boundary===undefined||seq<this.#boundary))throw Error('Early control');
      if(key==='control'&&this.#context&&(!Number.isSafeInteger(event.origin)||
        event.origin>seq||event.origin<this.#boundary))throw Error('Invalid control origin');
      const errors=event.protocol_errors===undefined?[]:event.protocol_errors;
      const calls=event.delegations;
      const veto=event.veto;
      if(veto!==undefined||!Array.isArray(errors)||errors.length||!Array.isArray(calls)||calls.length>1||
         calls.some(x=>typeof x!=='string'||!x.trim())){
        // Retire pending permissions even if a host catches the exception.
        this.#permission=null;
        const local=key==='control'&&Array.isArray(errors)&&!errors.length&&
          Array.isArray(calls)&&!calls.length&&this.#endpoint!==undefined&&
          (veto==='overlap'&&seq>=this.#endpoint||veto==='expired'&&seq===this.#endpoint+2);
        const reason=local?veto:Array.isArray(errors)&&errors.length?
          (errors.length===1&&errors[0]==='Unsettled endpoint'?'tail-limit':'protocol'):'malformed';
        const tail=Number.isInteger(event.tail)&&event.tail>=1&&event.tail<=2?event.tail:0;
        this.emit('lane.rejected',{seq,lane:key,reason,tail,errors:Array.isArray(errors)?errors.length:null,
          calls:Array.isArray(calls)?calls.length:null});
        // A rejected control is never assent. Keep listening once, only
        // inside a previously confirmed pause with no outstanding work.
        if(this.#clarify&&this.#paused&&this.#issuedOnce&&!this.#asked&&!this.#pending&&
            !this.#intent&&key==='control'&&seq>=this.#endpoint&&
            (local||veto===undefined&&Array.isArray(calls)&&calls.length===0&&Array.isArray(errors)&&errors.length===1&&
            ['Unsettled endpoint','unclosed_delegation_at_turn_end'].includes(errors[0]))){
          this.#asked=true;
          this.#intent='clarify';
          return 'clarify';
        }
        this.#retired=true;
        throw Error('Invalid decision');
      }
      const wire=key==='goal'?this.#goal:this.#ctrl;
      const r=wire.receive({type:'chunk',state:event.state,seq,delegations:event.delegations});
      if(!r)continue;
      if(key==='goal'){
        if(this.#action)throw Error('Duplicate task');
        this.#action=r;
        this.emit('candidate',{seq,goal:r.goals[0]});
      }else{
        if(this.#feedback&&(this.#endpoint===undefined||(this.#context?event.origin:seq)<this.#endpoint)){
          this.emit('early.control',{seq});
          continue;
        }
        if(this.#intent||this.#pending)throw Error('Duplicate control');
        const label=r.goals[0].replace(/[。！! ]+$/u,'');
        if(this.#resolve&&(this.#aligned||!names.has(label))){
          this.#pending=Object.freeze({label,seq});
          return this.#pending;
        }
        return this.#apply({seq,label},names.get(label)??'hold');
      }
    }
  }
  resolve(ticket,intent){
    if(!ticket||ticket!==this.#pending||this.#retired)throw Error('Expired classification');
    this.#pending=null;
    // A classifier cannot convert an explicit instruction to wait into fresh authority.
    if(this.#context&&['ack','mute'].includes(intent)&&/等待|暂停|暂缓|挂起|稍后|取消|终止|待命|等候|先别操作|不要继续|别再执行/u.test(ticket.label)){
      this.emit('veto',{seq:ticket.seq,intent});
      intent='hold';
    }
    // A continuation after a patch needs a separate re-grant. Do not
    // replay the patch or revive the initial plan on a generic ack.
    if(this.#amend&&this.#patch&&['ack','mute','carry'].includes(intent))intent='hold';
    return this.#apply(ticket,intent);
  }
  #apply({seq,label},intent){
    // A supported acknowledgment while paused keeps the same task paused.
    // It cannot re-open the write gate, but the next utterance may be heard.
    if(this.#afterSave&&this.#paused&&intent==='ack')intent='pause';
    // A pause can be cleared only by a new, quoted
    // work grant. An old acknowledgment or a change cannot clear it.
    if(this.#paused&&!['cancel','pause','carry'].includes(intent))intent='hold';
    if(intent==='carry'){
      this.#restoring=this.#paused&&this.#issuedOnce;
      this.#paused=false;
    }
    if(this.#amend&&intent==='revise')this.#patch=label;
    this.#intent=intent;
    this.emit('classification',{seq,label,intent});
    if(this.#allowResume&&intent==='pause'&&(!this.#issuedOnce||this.#afterSave)&&!this.#patch){
      this.#paused=true;
      return intent;
    }
    if(!(this.#amend&&intent==='revise')&&intent!=='mute'&&intent!=='ack'&&intent!=='carry')this.#retired=true;
    return intent;
  }
  take(listening){
    if(listening||this.#paused||this.#retired||this.held||this.#issued||!this.#action)return;
    this.#issuedOnce=this.#issued=true;
    this.#permission=Object.freeze({goals:this.#patch?Object.freeze([this.#patch]):this.#action.goals,
      original:this.#action.goals[0],seq:this.#last,
      original_seq:this.#action.seq,intent:this.#intent,restoring:this.#restoring});
    return this.#permission;
  }
}
module.exports={SplitTurn,PROFILE};
