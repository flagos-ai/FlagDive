'use strict';
const {setTimeout:sleep}=require('node:timers/promises');

// The judge runs only after disconnect. Never touch the editor or issue
// another input to resolve an uncertain or delayed write.
async function observePersistence({posted,clock,read,signal,wait=sleep}){
  if(!Number.isFinite(posted))return;
  const deadline=posted+20000;
  while(!signal?.aborted){
    const remaining=deadline-clock();
    if(remaining<0)break;
    const exact=await read();
    const at=clock();
    if(signal?.aborted||at>deadline)break;
    if(exact)return {posted,exactAt:at};
    if(at===deadline)break;
    await wait(Math.min(100,deadline-at));
  }
  return {posted,exactAt:null};
}
module.exports={observePersistence};
