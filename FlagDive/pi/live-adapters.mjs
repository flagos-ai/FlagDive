import {randomUUID} from 'node:crypto';

// Bind one MiniCPM function-call channel to a specific task generation.
// No transcript listener, device tools or model-initiated resume.
export function miniForeground(task,{respond,onCorrection}){
  const grant=task.token();
  const kinds=['query','stop_speech','pause','cancel','revise'];
  const tools=[{name:'background_task',description:'Query verified progress, mute speech, pause, cancel or request a correction. Never resume.',
    parameters:{type:'object',required:['kind'],additionalProperties:false,
      properties:{kind:{type:'string',enum:kinds},change:{type:'string'}}}}];
  async function onCall(id,name,args){
    let result;
    try{
      const {kind,change}=args;
      if(name!=='background_task'||!kinds.includes(kind)||Object.keys(args).some(k=>!['kind','change'].includes(k))||
         (kind==='revise'?(typeof change!=='string'||!change.trim()||change.length>1024):change!==undefined))
        throw Error('Bad intent');
      const state=await task.control({...grant,kind:kind==='revise'?'pause':kind});
      // The host must validate/resolve the proposed edit against pending steps.
      if(kind==='revise'){
        if(state.status!=='paused')throw Error('Task not paused');
        await task.settled();
        const edit=await onCorrection(change,state);
        const {task_id,revision,generation}=state;
        await task.control({task_id,revision,generation,kind,step_id:edit.step_id,patch:edit.patch});
      }
      const {status,confirmed,steps}=task.snapshot();
      result={ok:true,status,confirmed,total:steps.length};
    }catch{result={ok:false,status:'rejected'}}
    return respond(id,result);
  }
  return {tools,onCall,scope:'conversation',hz:10,unitMs:1000,omni:true};
}

// Explicitly injected, host-approved /v1/cua/act JSON transport. No endpoint
// discovery, implicit media capture, raw commands or bundled write replay.
export function skyDecision({observe,act,isCurrent}){
  return async({task,step,kind,signal})=>{
    signal.throwIfAborted();
    const {id,width,height,png}=await observe(signal);
    signal.throwIfAborted();
    if(typeof step.objective!=='string'||!step.objective.trim()||!id||!Buffer.isBuffer(png)||!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||
       width<=0||height<=0||isCurrent(id)!==true)throw Error('Invalid observation');
    const request_id=randomUUID();
    const result=await act({version:1,request_id,episode_id:[task.task_id,task.revision,task.generation].join(':'),
      domain:'desktop',mode:'skycua_dual',task:[step.objective,JSON.stringify(step.constraints)].filter(Boolean).join('\n'),context:{},
      observation:{width,height,encoding:'png',data:png.toString('base64')}},signal);
    signal.throwIfAborted();
    const plan=result?.plan;
    if(result?.version!==1||result.request_id!==request_id||result.status!=='ok'||
       plan?.coordinate_protocol!=='normalized_0_1'||plan.terminal||!Array.isArray(plan.actions)||
       plan.actions.length!==1||plan.actions[0]?.kind!==kind||(plan.actions[0].repeat??1)!==1||
       isCurrent(id)!==true)throw Error('Unbound or unsupported proposal');
    const action=plan.actions[0];
    for(const point of [action.point,action.end_point]){
      if(point!=null&&(!Array.isArray(point)||point.length!==2||
         !Array.from(point).every(n=>Number.isFinite(n)&&n>=0&&n<=1)))throw Error('Invalid point');
    }
    return {kind,args:{observation_id:id,action}};
  };
}

// Implements the optional MOSS-Live client SDK TaskRunner contract. The
// application owns the socket, transcript consent and delegation admission.
export function mossRunner(prepare){
  const seen=new Set();
  return async({sessionId,delegationId,objective,context,purpose},{signal,reportProgress})=>{
    signal.throwIfAborted();
    const key=JSON.stringify([sessionId,delegationId]);
    if(seen.size>=1024||![sessionId,delegationId,objective].every(s=>typeof s==='string'&&s.trim())||
       !['task','reasoning'].includes(purpose)||seen.has(key))throw Error('Invalid or duplicate delegation');
    seen.add(key);
    const task=await prepare({sessionId,delegationId,objective,context,purpose},signal);
    if(signal.aborted){await task.emergencyStop();signal.throwIfAborted()}
    const {promise,resolve,reject}=Promise.withResolvers();
    const abort=()=>{task.emergencyStop().catch(reject)};
    signal.addEventListener('abort',abort,{once:true});
    let count=-1;
    const unsubscribe=task.subscribe(({status,confirmed,steps})=>{
      if(signal.aborted||status==='cancelled')return reject(Error('Cancelled'));
      if(status==='complete')return resolve('Verified '+confirmed+'/'+steps.length);
      if(count!==confirmed){
        count=confirmed;
        reportProgress('Verified '+confirmed+'/'+steps.length,{spoken:false});
      }
    });
    try{
      task.drive(task.token()).catch(reject);
      const result=await promise;
      signal.throwIfAborted();
      return result;
    }finally{
      unsubscribe();
      signal.removeEventListener('abort',abort);
      await task.settled();
    }
  };
}
