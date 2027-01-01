'use strict';
const {LiveWire}=require('./wire.cjs');
const PROFILE='flagdive-split/1';
const names=new Map([['附和','ack'],['静音继续','mute'],['取消','cancel'],
  ['暂停','pause'],['修改','revise'],['待确认','hold']]);

// One initial utterance and one overlapping follow-up. Only an independently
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
  constructor(emit){
    this.emit=emit;
    for(const w of [this.#goal,this.#ctrl])w.receive({type:'ready',chunk_ms:400,sample_rate:16000});
  }
  get held(){return this.#boundary!==undefined&&!this.#intent}
  get muted(){return this.#retired||this.held||this.#intent==='mute'}
  current(ticket){return !this.#retired&&!this.held&&ticket===this.#permission}
  boundary(seq,offset){
    if(this.#boundary!==undefined||!Number.isSafeInteger(seq)||seq<=this.#last||
        !Number.isInteger(offset)||offset<0||offset>=6400)throw Error('Unbound boundary');
    this.#boundary=seq;
    this.#permission=null;
    this.#issued=false;
    return {type:'boundary',seq,offset};
  }
  consume({seq,lanes}){
    if(seq!==this.#last+1||!lanes||typeof lanes!=='object')throw Error('Missing split channel');
    this.#last=seq;
    if(this.#retired)return;
    for(const key of ['goal','control']){
      const event=lanes[key];
      if(!event)continue;
      if(key==='control'&&(this.#boundary===undefined||seq<this.#boundary))throw Error('Early control');
      if(event.protocol_errors?.length||event.delegations?.length>1)throw Error('Invalid decision');
      const wire=key==='goal'?this.#goal:this.#ctrl;
      const r=wire.receive({type:'chunk',state:event.state,seq,delegations:event.delegations});
      if(!r)continue;
      if(key==='goal'){
        if(this.#action)throw Error('Duplicate task');
        this.#action=r;
        this.emit('candidate',{seq,goal:r.goals[0]});
      }else{
        if(this.#intent)throw Error('Duplicate control');
        const label=r.goals[0].replace(/[。！! ]+$/u,'');
        this.#intent=names.get(label)??'hold';
        this.emit('classification',{seq,label,intent:this.#intent});
        if(this.#intent!=='mute'&&this.#intent!=='ack')this.#retired=true;
        return this.#intent;
      }
    }
  }
  take(listening){
    if(listening||this.#retired||this.held||this.#issued||!this.#action)return;
    this.#issued=true;
    this.#permission=Object.freeze({goals:this.#action.goals,seq:this.#last,
      original_seq:this.#action.seq,intent:this.#intent});
    return this.#permission;
  }
}
module.exports={SplitTurn,PROFILE};
