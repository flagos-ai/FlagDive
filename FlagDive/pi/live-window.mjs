// A Pi plugin may own a bounded native batch with its own per-operation
// receipts. Keep the shared writer until the plugin and readback settle.
import {createLiveTask} from './live-task.mjs';

export async function runWindowBatch({signal,guard,run,verify,note}){
  signal.throwIfAborted();
  let reply,failure;
  const device={
    type:'computer',actions:['apply'],
    async dispatch(_args,ctx){
      ctx.guard();
      try{
        reply=await run(ctx.guard);
        ctx.guard();
        ctx.accepted();
      }catch(error){failure=error;throw error}
      return reply;
    },
    async verify(value,ctx){
      ctx.guard();
      const ok=await verify(value);
      ctx.observed();
      return ok===true;
    }
  };
  const task=createLiveTask({devices:{window:device},authorize:()=>{guard();return true},
    plan:[{kind:'apply',device:'window',ttl_ms:48000}],
    decide:()=>({kind:'apply',args:{}}),note});
  const cancel=()=>{void task.emergencyStop()};
  signal.addEventListener('abort',cancel,{once:true});
  try{
    const state=await task.drive(task.token());
    signal.throwIfAborted();
    if(state.status!=='complete')throw failure||Error('Unverified window batch');
    return reply;
  }finally{
    signal.removeEventListener('abort',cancel);
  }
}
