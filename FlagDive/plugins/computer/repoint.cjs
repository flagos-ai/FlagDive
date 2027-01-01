'use strict';
const stamp=jpeg=>require('node:crypto').createHash('sha256').update(jpeg).digest('hex');

// A single recovery opportunity at the *first* action boundary. A lack of
// pixel change is ambiguous. Never infer failure, synthesize an input or
// start a new plan over an earlier edit. The owner retains all write guards.
class FirstClickReview {
  #spent=false;
  #previous;
  #view;
  constructor({match,signal}){
    if(typeof match!=='function'||!signal)throw Error('missing visual boundary');
    this.match=match;
    this.signal=signal;
  }
  get reminder(){
    if(this.#previous)return 'One click was sent. No visible change was observed. Inspect the current image and decide what remains. Do not repeat the same click.';
  }
  check(input,jpeg){
    if(this.#previous&&stamp(jpeg)===this.#view&&['CLICK','DOUBLE_CLICK'].includes(input.action)&&
       input.x===this.#previous.x&&input.y===this.#previous.y)
      throw Error('repeated_without_change');
  }
  async fresh(jpeg){
    this.signal.throwIfAborted();
    const same=await this.match(jpeg);
    this.signal.throwIfAborted();
    if(same!==true)throw Error('scene_changed');
  }
  async reconsider({actor,input,before,after,replace}){
    this.signal.throwIfAborted();
    if(this.#spent){
      if(after?.jpeg!==before?.jpeg)this.#previous=undefined;
      return false;
    }
    this.#spent=true;
    if(input?.action!=='CLICK'||before?.type!=='observation'||after?.type!=='observation'||
       before.step!==0||after.step!==1||before.epoch!==after.epoch||
       typeof before.jpeg!=='string'||!before.jpeg||after.jpeg!==before.jpeg)return false;
    if(![input.x,input.y].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('invalid click boundary');
    const jpeg=after.jpeg;
    // The operator can observe the trigger without changing the connection.
    if(!replace)return true;
    await this.fresh(jpeg);
    const settled=actor.receiptFence();
    const stats=await actor.finish(jpeg);
    this.signal.throwIfAborted();
    if(stats.errors!==0||settled()!==true)throw Error('unverified_receipt');
    await this.fresh(jpeg);
    this.#previous={x:input.x,y:input.y};
    this.#view=stamp(jpeg);
    await replace();
    await this.fresh(jpeg);
    return true;
  }
}
module.exports={FirstClickReview};
