'use strict';
// One permit per OS command, bound to the outstanding Pi action. A save
// cannot be approved before a paste, nor may a denial be retried.
function permits(seq,check){
  let next='paste';
  return ({stage,seq:received})=>{
    if(!next||received!==seq||stage!==next){
      next=null;
      throw Error('Unexpected write checkpoint');
    }
    next=null;
    let granted=false;
    try{check();granted=true}catch{}
    if(granted&&stage==='paste')next='save';
    return {stage,seq,granted};
  };
}
module.exports={permits};
