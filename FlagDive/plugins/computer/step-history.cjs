'use strict';

// Episode-local facts for a replacement controller. No commands, text,
// screen data, user instructions or identifiers survive in the ledger.
const roles=Object.freeze(['file','content','search','address','value']);
const role=value=>roles.includes(value)?value:'unknown';

class StepHistory {
  #steps=0;
  #changed=0;
  #waits=0;
  #declined=0;
  #typed=0;
  #lastWrite;
  #intended;
  accepts(purpose){
    if(!roles.includes(purpose))return false;
    this.#intended??=purpose;
    return purpose===this.#intended;
  }
  result(result){
    if(result?.posted===false)this.#declined++;
  }
  confirmed(action,{step,changed,purpose}){
    if(!Number.isSafeInteger(step)||step!==this.#steps+1||typeof changed!=='boolean')
      throw Error('Missing step confirmation');
    this.#steps=step;
    if(action==='WAIT'){this.#waits++;return}
    if(changed)this.#changed++;
    // Idle animation and pointer motion cannot withdraw a pending purpose.
    // A visible interaction permits a new request, never an automatic replay.
    if(changed&&(action.endsWith('CLICK')||action==='PRESS'||action==='HOTKEY'))this.#intended=undefined;
    if(action==='TYPING'){
      this.#intended=undefined;
      this.#typed++;
      this.#lastWrite={step,role:role(purpose)};
    }
  }
  counts(){
    return {inputs:this.#steps-this.#waits,changed:this.#changed,waits:this.#waits,
      declined:this.#declined,typed:this.#typed,lastWriteStep:this.#lastWrite?.step};
  }
  describe(){
    const w=this.#lastWrite;
    return 'The desktop received '+(this.#steps-this.#waits)+' inputs and '+this.#waits+' waits. '+
      'The screen changed after '+this.#changed+' inputs. '+this.#declined+' proposals were declined. '+
      'There were '+this.#typed+' typing steps'+(w?' (last at step '+w.step+' for '+w.role+')':'')+
      '. Verify progress visually. The withheld request was for '+role(this.#intended)+'. ';
  }
}
module.exports={StepHistory,roles};
