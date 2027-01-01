// One host-owned writer for tasks sharing these Pi device adapters. The
// adapters retain their native preflight, tool schemas and stop mechanisms.
import {randomUUID} from 'node:crypto';
import {TaskState} from '../solo/task-state.cjs';
import {Generations} from '../solo/turns.cjs';

// Share a process-local writer by default. Separate scopes are for
// independent devices, never a substitute for device-side exclusion.
const sharedScope={};
const writers=new WeakMap();
const stopFailed=Symbol('stop failed');
const spaces={computer:['screen_px'],robot:['camera_px','robot_mm']};
const id=value=>typeof value==='string'&&value.trim().length>0;
const clone=structuredClone;

function checkLocation(point,step,observation,now){
  const axes=step.space==='robot_mm'?3:2;
  if(!point||point.device!==step.device||point.space!==step.space||point.target!==step.target||
    point.observation_id!==observation.id||point.captured_ms!==observation.captured_ms||
    !Number.isFinite(point.expires_ms)||point.expires_ms>observation.expires_ms||now>=point.expires_ms||
    !Number.isFinite(point.uncertainty)||point.uncertainty<0||
    !Array.isArray(point.coordinates)||point.coordinates.length!==axes||
    !Array.from(point.coordinates).every(Number.isFinite))throw Error('Invalid or expired grounding');
}

export function createAgentRuntime({devices,authorize,scope=sharedScope,now=()=>performance.now(),note=()=>{},stopSpeech=()=>{}}){
  const adapters=new Map(Object.entries(devices));
  if(typeof authorize!=='function')throw Error('Missing host authorization');
  if(!scope||typeof scope!=='object')throw Error('Invalid writer scope');
  function acquire(owner){
    if(writers.get(scope)===stopFailed)throw Error('Device stop failed');
    if(writers.has(scope))throw Error('Agent writer busy');
    writers.set(scope,owner);
  }
  function validate(plan){
    if(!Array.isArray(plan)||!plan.length)throw Error('Missing plan');
    for(const step of plan){
      const device=adapters.get(step?.device);
      if(!device||!Object.hasOwn(spaces,device.type)||!Array.isArray(device.actions)||!device.actions.includes(step.kind)||
         typeof device.dispatch!=='function'||typeof device.verify!=='function'||
         !Number.isFinite(step.ttl_ms)||step.ttl_ms<=0)throw Error('Invalid device step');
      if(step.space!==undefined&&(!spaces[device.type].includes(step.space)||!id(step.target)||
        typeof device.locate!=='function'||typeof device.currentObservation!=='function'))
        throw Error('Unsupported coordinate space');
    }
  }

  function start(plan){
    validate(plan);
    const turns=new Generations();
    const task=new TaskState({plan,turns,resumeAfterEdit:false});
    let revision=0,preparing;
    const history=[];
    const last=new Map(),late=new Map();
    const snapshot=()=>({...task.snapshot(),revision});
    const record=(meta,state)=>{
      const receipt={...meta,state,at_ms:now()};
      history.push(receipt);
      note('agent.action',clone(receipt));
    };
    function current(token){
      if(token.task_id!==snapshot().task_id||token.revision!==revision||token.generation!==task.generation)
        throw Error('Superseded task');
    }
    async function readback(step,ctx,check){
      check();
      const action=last.get(ctx.index);
      if(!action)return 'absent'; // The adapter was never called.
      const late_reply=late.get(action.action_id);
      const device=adapters.get(step.device);
      const result=await device.readback?.(step,{...ctx,guard:check,action:clone(action),late_reply:clone(late_reply)})??'unknown';
      ctx.signal.throwIfAborted();
      check();
      if(ctx.state==='unknown'&&['confirmed','absent'].includes(result)){
        if(result==='absent')last.delete(ctx.index);
        record(action,result==='confirmed'?'verified':'absent');
      }
      return result;
    }

    // Only a trusted interaction adapter may call control. Speech content
    // alone carries no write capability. A revision always starts paused.
    async function control(event){
      event=clone(event);
      const {kind,generation}=event;
      current(event);
      if(['query','ack','transcript'].includes(kind))return snapshot();
      if(kind==='stop_speech'){stopSpeech();return snapshot()}
      if(kind==='pause'||kind==='cancel'||kind==='takeover'){
        if(kind==='takeover')task.takeover();
        else await task.control({kind,generation});
        return snapshot();
      }
      if(!['resume','revise','append'].includes(kind))throw Error('Invalid interaction');
      const {from,remove,steps}=event;
      if(kind!=='resume')validate(steps);
      const owner=Symbol('reconcile');
      function check(){
        current(event);
        if(writers.get(scope)!==owner)throw Error('Expired readback');
        if(authorize({type:'control',event:clone(event),task:snapshot()})!==true)
          throw Error('Control denied');
        current(event);
      }
      // A readback may use the same window or arm as another task.
      acquire(owner);
      try{
        check();
        await task.control({kind,generation,from,remove,steps,authorized:true,
          readback:(step,ctx)=>readback(step,ctx,check)});
        if(kind!=='resume')revision++;
        return snapshot();
      }finally{writers.delete(scope)}
    }

    async function run(decide=({kind})=>({kind,args:{}})){
      const state=snapshot(),index=state.next;
      if(index===null||preparing===state.generation)throw Error('Step unavailable');
      const step=task.stepAt(index),device=adapters.get(step.device);
      const {task_id,generation}=state;
      const signal=turns.current.signal;
      const meta={task_id,revision,generation,step_id:state.steps[index].step_id,action_id:randomUUID(),
        depends_on:state.steps.slice(0,index).map(s=>s.step_id),device:step.device,kind:step.kind,
        expires_ms:now()+step.ttl_ms};
      let location,proposal;
      function guard(){
        current(meta);
        signal.throwIfAborted();
        if(!Number.isFinite(meta.expires_ms)||!(now()<meta.expires_ms))throw Error('Expired action');
        if(location){
          const latest=device.currentObservation();
          if(latest?.id!==location.observation_id||latest.captured_ms!==location.captured_ms||
            !(latest.expires_ms>now()))throw Error('Superseded observation');
        }
      }
      function permit(){
        guard();
        if(authorize({type:'action',action:clone(meta),step:clone(step),args:clone(proposal.args),
          location:clone(location)})!==true)throw Error('Action denied');
        guard();
      }
      preparing=generation;
      try{
        if(step.space){
          const observation=clone(device.currentObservation());
          if(!id(observation?.id)||!Number.isFinite(observation.captured_ms)||observation.captured_ms>now()||
             !Number.isFinite(observation.expires_ms)||now()>=observation.expires_ms)throw Error('Invalid observation');
          location=clone(await device.locate({device:step.device,space:step.space,target:step.target,observation,signal}));
          checkLocation(location,step,observation,now());
          meta.expires_ms=Math.min(meta.expires_ms,location.expires_ms);
          meta.observation_id=observation.id;
        }
        guard();
        proposal=clone(await decide({task:clone(state),kind:step.kind,device:step.device,location:clone(location),signal}));
        guard();
        if(proposal?.kind!==step.kind||!proposal.args||Object.getPrototypeOf(proposal.args)!==Object.prototype||
          Object.keys(proposal).some(k=>!['kind','args'].includes(k)))throw Error('Invalid decision');
        permit();
        acquire(meta.action_id);
      }finally{
        if(preparing===generation)preparing=undefined;
      }

      let submitted=false,accepted=false,observed=false,open=true,dispatching=true;
      let stopping;
      async function stop(reason){
        try{return (await device.stop(clone(meta),reason))!==false}
        catch{return false}
      }
      const active=()=>{
        if(!open||writers.get(scope)!==meta.action_id)throw Error('Expired agent executor');
      };
      const queue={generation,
        invalidate(reason){
          if(!open||!submitted||!device.stop)return;
          stopping=stop(reason);
        },
        dispatch:(_kind,_index,fn)=>fn(null,()=>{},active)
      };
      const context={action:clone(meta),location:clone(location),signal,
        guard(){
          active();
          if(!dispatching)throw Error('Expired agent executor');
          permit();
        },
        accepted(){
          active();
          if(!dispatching||accepted)throw Error('Duplicate acceptance');
          accepted=true;
          record(meta,signal.aborted?'late_acceptance':'accepted');
        }
      };
      try{
        const result=await task.run({generation,index,queue,
          async execute(){
            context.guard();
            record(meta,'dispatched');
            context.guard();
            submitted=true;
            last.set(index,{...meta});
            try{
              const reply=await device.dispatch(clone(proposal.args),context);
              if(signal.aborted){
                late.set(meta.action_id,clone(reply));
                record(meta,'late_reply');
              }
              return reply;
            }finally{dispatching=false}
          },
          async verify(_step,reply,ctx){
            if(!accepted)throw Error('Missing device acceptance');
            const ok=await device.verify(reply,{action:clone(meta),signal,guard(){ctx.guard();permit()},observed(){
              ctx.guard();
              if(observed)throw Error('Duplicate observation');
              observed=true;
              record(meta,'observed');
            }});
            return observed&&ok===true;
          }
        });
        record(meta,'verified');
        return result;
      }catch(error){
        record(meta,submitted?'unknown':'rejected');
        throw error;
      }finally{
        open=false;
        // Stop starts synchronously on abort. Only writer release waits.
        if(stopping&&!await stopping){
          writers.set(scope,stopFailed);
          record(meta,'stop_failed');
        }else writers.delete(scope);
      }
    }
    return {snapshot,control,run,receipts:()=>clone(history),lateReply:actionId=>clone(late.get(actionId))};
  }
  return {start};
}
