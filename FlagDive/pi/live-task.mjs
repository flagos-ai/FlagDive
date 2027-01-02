// An opt-in interaction owner. Shared Agent Runtime still owns every effect.
import {createAgentRuntime} from './agent.mjs';

function stamp({task_id,revision,generation}){
  return {task_id,revision,generation};
}
const current=(a,b)=>a.task_id===b.task_id&&a.revision===b.revision&&a.generation===b.generation;

export function createLiveTask({plan,decide,stopSpeech=()=>{},...host}){
  if(typeof decide!=='function')throw Error('Missing decision adapter');
  const task=createAgentRuntime({...host,stopSpeech}).start(plan);
  let steps=structuredClone(plan),running,editing=false;
  const listeners=new Set(),drives=new Set();
  const settled=()=>Promise.allSettled([...drives]);
  const snapshot=()=>task.snapshot();
  const token=()=>stamp(snapshot());
  function publish(){
    const state=snapshot();
    for(const listener of listeners){
      try{listener(structuredClone(state))}catch{/* Observers cannot release the writer. */}
    }
    return state;
  }
  function subscribe(fn){
    listeners.add(fn);
    return ()=>listeners.delete(fn);
  }
  // Cancel first, even when speech cannot be stopped or a decision is blocked.
  function interrupt(kind='pause'){
    if(!['pause','cancel','takeover'].includes(kind))throw Error('Invalid interruption');
    const halted=task.control({...token(),kind});
    try{stopSpeech()}catch{/* Playback failure must not undo cancellation. */}
    return halted.then(publish);
  }
  const emergencyStop=()=>interrupt('cancel');
  async function control(event){
    const input=structuredClone(event);
    if(!current(input,token()))throw Error('Superseded task');
    const {kind}=input;
    if(['query','ack','aside','unrelated','transcript'].includes(kind))return snapshot();
    if(kind==='emergency_stop')return emergencyStop();
    if(kind==='stop_speech')return task.control({...token(),kind});
    if(['pause','takeover','cancel'].includes(kind))return interrupt(kind);
    if(editing)throw Error('Control busy');
    editing=true;
    try{
      if(kind==='revise'){
        const {step_id,patch}=input;
        const state=snapshot();
        const index=state.steps.findIndex(s=>s.step_id===step_id);
        if(index<state.confirmed||!patch||Object.getPrototypeOf(patch)!==Object.prototype||
           !Object.keys(patch).length||Object.keys(patch).some(k=>!Object.hasOwn(steps[index].constraints??{},k)))
          throw Error('Invalid constraint edit');
        const step={...steps[index],constraints:{...steps[index].constraints,...patch}};
        await task.control({...token(),kind,from:index,remove:1,steps:[step]});
        steps[index]=step;
      }else if(kind==='resume'){
        await task.control({...token(),kind});
      }else throw Error('Unknown control');
    }finally{editing=false}
    return publish();
  }
  // Run to a verified boundary, never auto-resume a pause or retry an unknown write.
  function drive(grant){
    const state=snapshot();
    if(editing||state.status!=='active'||!current(grant,state))throw Error('Inactive or stale grant');
    if(running&&current(running.token,state))return running.promise;
    const owner={token:stamp(state)};
    running=owner;
    owner.promise=Promise.resolve().then(async()=>{
      while(current(owner.token,token())&&snapshot().next!==null){
        try{
          await task.run(ctx=>decide({...ctx,step:structuredClone(steps[ctx.task.next])}));
        }catch(error){
          if(!current(owner.token,token()))return publish();
          await control({...owner.token,kind:'pause'});
          throw error;
        }
        publish();
      }
      return snapshot();
    }).finally(()=>{if(running===owner)running=undefined});
    drives.add(owner.promise);
    const release=()=>drives.delete(owner.promise);
    owner.promise.then(release,release);
    return owner.promise;
  }
  return {drive,control,interrupt,emergencyStop,snapshot,token,subscribe,settled,receipts:task.receipts};
}
