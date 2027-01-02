'use strict';
const {setTimeout:delay}=require('node:timers/promises');

// For a model finish arriving in the same callback burst as a single
// outstanding write. No second mutation, no implicit finish or tool replay.
async function canFinish({write,revision,signal,active,applied,frame,
  clock=()=>performance.now(),wait=delay,budget=2400}){
  if(!write||write.revision!==revision||!write.id)return false;
  const expiry=clock()+budget;
  const live=()=>!signal.aborted&&active()&&clock()<=expiry;
  try{
    while(live()){
      if(write.failed)return false;
      if(write.settled&&write.saved&&applied(write.id)){
        await frame();
        return live()&&applied(write.id);
      }
      await wait(10,undefined,{signal});
    }
  }catch{return false}
  return false;
}
module.exports={canFinish};
