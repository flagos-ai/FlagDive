// Simulation only. One TaskState step can issue several independent Pi calls.
// Only the host can change the plan, authorize release or verify a step.
import {createRuntime} from '../../pi/runtime.mjs';

const coordinate=(minimum,maximum)=>({type:'integer',minimum,maximum});
const tool=(name,description,properties)=>({name,description,parameters:{
  type:'object',additionalProperties:false,properties,required:Object.keys(properties)
}});
const plugin={id:'robot',label:'Simulated arm',tools:()=>[
  tool('robot_move','Move the tip to absolute world coordinates in millimetres. Keep the gripper state.',{
    x:coordinate(-600,600),y:coordinate(-500,120),z:coordinate(30,400)
  }),
  tool('robot_grip','Set the gripper at its current position. Closing does not confirm a grasp.',{
    closed:{type:'boolean'}
  })
]};

export const maxFrameAgeMs=200;
function ageMs(driver,frame){
  const age=driver.now()-frame.captured_ms;
  if(!Number.isFinite(age)||age<0||age>maxFrameAgeMs)throw Error('Stale robot frame');
  return age;
}

// Unlike a desktop queue, there is no window to refocus. Invalidation clears
// the motion input immediately, including while Pi is awaiting a receipt.
function stepQueue(driver,generation,note){
  let active=false;
  return {
    generation,
    invalidate(reason){
      this.cancelled=reason;
      if(active)driver.hold();
    },
    async dispatch(kind,index,fn){
      active=true;
      try{
        const check=()=>{if(!active||this.cancelled)throw Error('Inactive robot step')};
        return await fn(null,phase=>note('robot.phase',{generation,index,kind,phase}),check);
      }finally{active=false}
    }
  };
}

export function createRobot({driver,note=()=>{},guard}){
  return armSession(driver,note,plugin,(name,args)=>name==='robot_grip'&&!args.closed,guard);
}

// Simulation-only keyboard/pointer transport. A Space press is a release
// exactly when the latest observation says the fingers are commanded closed.
export function createPanelRobot({driver,tools,note=()=>{}}){
  if(!tools.every(t=>['drag_to','key_hold','press_space'].includes(t.name)))throw Error('Invalid panel tools');
  return armSession(driver,note,{id:'arm-gui',tools:()=>tools},
    (name,args,live)=>name==='press_space'&&live.closed);
}

function armSession(driver,note,capability,opens,guard){
  const pi=createRuntime({plugins:[capability],note});
  const seen=new Set();
  let serial=0,busy=false;
  function observe(){
    // Never forward the simulator's raw state, target objects or judge fields.
    const state=driver.read();
    if(!state||!Array.isArray(state.tip)||state.tip.length!==3||
        !state.tip.every(Number.isFinite)||!Number.isFinite(state.opening)||
        typeof state.closed!=='boolean'||!Number.isFinite(state.captured_ms))
      throw Error('Missing robot observation');
    ageMs(driver,state);
    return {frame:++serial,captured_ms:state.captured_ms,tip_mm:[...state.tip],
      opening_mm:state.opening,closed:state.closed};
  }

  async function run({task,generation,index,execute,verify,model,allowRelease}){
    if(busy)throw Error('Robot busy');
    busy=true;
    const queue=stepQueue(driver,generation,note);
    async function perform(step,ctx){
      let frame=null,pending=false,accepting=true,uncertain=false;
      const check=()=>{
        ctx.guard();
        guard?.();
        if(!accepting)throw Error('Expired robot executor');
      };
      function capture(){
        check();
        if(pending)throw Error('Robot busy');
        frame=null;
        frame=observe();
        return structuredClone(frame);
      }
      async function dispatch({id,name,args,frame:source}){
        check();
        if(typeof id!=='string'||!id||id.length>128||seen.has(id))throw Error('Invalid or duplicate robot call');
        seen.add(id);
        if(pending)throw Error('Robot busy');
        if(!frame||source!==frame.frame)throw Error('Missing or superseded robot frame');
        const before=frame;
        frame=null;
        pending=true;
        try{
          const result=await pi.dispatch({id,name,args,model,signal:ctx.signal,execute:async validated=>{
            check();
            const age=ageMs(driver,before);
            const live=observe();
            if(live.captured_ms<before.captured_ms)throw Error('Robot clock regressed');
            if(opens(name,validated,live)&&allowRelease?.(step,live)!==true)
              throw Error('Release not authorized');
            note('robot.command',{generation,index,id,name,frame:source,age_ms:age});
            check();
            uncertain=true;
            await driver.apply(name,validated,check);
            check();
            const after=observe();
            if(after.captured_ms<=live.captured_ms)throw Error('Missing post-action observation');
            return {id,generation,observation:after};
          }});
          uncertain=false;
          return result;
        }catch(error){
          // A caller catching a lost receipt must not be able to keep writing.
          if(uncertain&&!ctx.signal.aborted)task.pause();
          throw error;
        }finally{pending=false}
      }
      try{
        // Keep the release policy bound to the original, independently authorized step.
        const reply=await execute(structuredClone(step),{capture,dispatch});
        check();
        if(pending)throw Error('Robot command still running');
        return reply;
      }finally{accepting=false}
    }
    try{return await task.run({generation,index,queue,verify,execute:perform})}
    finally{busy=false}
  }
  return {declarations:pi.declarations,run};
}
