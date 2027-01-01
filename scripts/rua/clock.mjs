import {setTimeout as sleep} from 'node:timers/promises';

// Exactly one tick owner. Async observations pump passive physics. When
// controlling the arm, only the driver steps physics, on the same timeline.
export function realClock(game,now=()=>performance.now()){
  const origin=now(),initial=Math.round(game.t*1000);
  const elapsed=()=>Math.round(game.t*1000)-initial;
  const lag=()=>now()-origin-elapsed();
  function catchUp(){
    if(lag()>200)throw Error('Simulation fell behind');
    while(lag()>=10){
      if(game.report)throw Error('Simulation ended');
      game.tick();
    }
  }
  async function during(fn){
    catchUp();
    let failure;
    const timer=setInterval(()=>{
      try{catchUp()}catch(e){failure=e;clearInterval(timer)}
    },5);
    try{
      const result=await fn();
      if(failure)throw failure;
      catchUp();
      return result;
    }finally{clearInterval(timer)}
  }
  async function beforeTick(){
    const delay=10-lag();
    if(delay>0)await sleep(delay);
    if(lag()>200)throw Error('Simulation fell behind');
  }
  return {during,beforeTick,elapsed,lag};
}
