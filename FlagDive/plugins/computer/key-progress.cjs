'use strict';
const {Recovery}=require('../../../third_party/desktop-feedback/history.cjs');

// One connection. Compare only adjacent, observed, non-printing key
// presses. Never infer field contents, success or failure from pixels.
class KeyProgress {
  #history;
  #last;
  #ready=false;

  // Freeze the fence at the first proposal, before any later ACK.
  offer(id,calls){
    this.#ready=true;
    for(const [other,state] of calls){
      if(other!==id&&state!=='applied'){this.#ready=false;break}
    }
  }
  clear(){
    this.#last=undefined;
    this.#ready=false;
    this.#history=undefined;
  }
  record(input,scene,status){
    if(input?.action!=='PRESS'||!scene||!['screen_changed','screen_unchanged'].includes(status)){
      this.clear();
      return;
    }
    const unchanged=status==='screen_unchanged';
    if(input.key.length===1||input.key==='space'){
      this.clear();
      return {relation:'printable',unchanged,review:false};
    }
    const sameView=this.#last?.scene===scene;
    const relation=!sameView?'first':this.#last.key===input.key?'same':'different';
    const confirmed=this.#ready;
    this.#ready=false;
    if(!unchanged||relation!=='same')this.clear();
    let review=false;
    if(unchanged){
      this.#history??=new Recovery();
      const prior=this.#history.avoids(scene,input.key);
      // A late ACK cannot move an already missed review later in the run.
      review=this.#history.record(scene,input.key,scene)&&!prior&&confirmed;
      this.#last={scene,key:input.key};
    }
    return {relation,unchanged,confirmed,review};
  }
}
module.exports={KeyProgress};
