'use strict';

// Signals must reach the cancellation path during setup and the disk audit,
// too. Keep both handlers installed until the last ownership check finishes.
async function withTrialCleanup(run,cleanup,stopped,host=process){
  const controller=new AbortController();
  const {signal}=controller;
  const stop=()=>controller.abort();
  host.on('SIGINT',stop);
  host.on('SIGTERM',stop);
  const timer=setInterval(()=>{if(stopped())stop()},60);
  try{
    if(stopped())stop();
    signal.throwIfAborted();
    await run(signal);
    signal.throwIfAborted();
  }finally{
    clearInterval(timer);
    try{await cleanup()}
    finally{
      host.off('SIGINT',stop);
      host.off('SIGTERM',stop);
    }
  }
}
module.exports={withTrialCleanup};
