// Deterministic semantic inputs, real process-local cancellation and receipts.
// No network, desktop, microphone, model, or platform SDK.
import {createLiveTask} from '../FlagDive/pi/live-task.mjs';
import {miniForeground} from '../FlagDive/pi/live-adapters.mjs';

const n=100,block=[],query=[],correction=[];
let falseStops=0,preserved=0,stale=0,blocked=0;
for(let i=0;i<n;i++){
  const entered=Promise.withResolvers(),writes=[];
  let aborted;
  const task=createLiveTask({
    plan:[{device:'mock',kind:'edit',ttl_ms:3000,constraints:{value:i,keep:'item-'+i}}],
    scope:{},authorize:()=>true,
    devices:{mock:{type:'computer',actions:['edit'],
      dispatch(args,ctx){ctx.guard();writes.push(args);ctx.accepted()},
      verify(_,ctx){ctx.observed();return true}
    }},
    async decide({kind,signal,step,task}){
      if(!task.revision){
        entered.resolve();
        await new Promise(resolve=>signal.addEventListener('abort',()=>{
          aborted=performance.now();resolve();
        },{once:true}));
      }
      return {kind,args:step.constraints};
    }
  });
  const initial=task.token(),old=task.drive(initial);
  await entered.promise;
  const {onCall}=miniForeground(task,{respond:(_,r)=>r,
    onCorrection:(value,state)=>({step_id:state.steps[0].step_id,patch:{value}})});
  for(const kind of ['ack','unrelated','aside','transcript','stop_speech','query']){
    const t=performance.now();
    if(kind==='query')await onCall('q','background_task',{kind});
    else await task.control({...initial,kind});
    if(kind==='query')query.push(performance.now()-t);
    if(aborted!==undefined||task.snapshot().status!=='active')falseStops++;
  }
  const t=performance.now();
  const answer=await onCall('r','background_task',{kind:'revise',change:'new-'+i});
  if(aborted!==undefined){block.push(aborted-t);blocked++}
  await old;
  if(answer.status!=='paused')throw Error('Unexpected state');
  await task.control({...task.token(),kind:'resume'});
  const result=await task.drive(task.token());
  correction.push(performance.now()-t);
  stale+=writes.filter(w=>w.value===i).length;
  if(result.status==='complete'&&writes.length===1&&writes[0].value==='new-'+i&&writes[0].keep==='item-'+i)preserved++;
}
function stats(times){
  times.sort((a,b)=>a-b);
  const pick=p=>times.length?Number(times[Math.ceil(times.length*p)-1].toFixed(4)):null;
  return {n:times.length,p50:pick(.5),p95:pick(.95)};
}
console.log(JSON.stringify({fixture:'offline-semantic',node:process.version,n,blocked,
  neutralEvents:6*n,falseStops,preserved,stale,ms:{block:stats(block),query:stats(query),correctVerify:stats(correction)}}));
if(blocked!==n||preserved!==n||stale||falseStops)process.exitCode=1;
