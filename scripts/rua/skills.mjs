// Experimental E4 skills. Only two proposals are visible to the model.
// Every internal command still crosses the normal Pi and TaskState gates.
import {createRuntime} from '../../FlagDive/pi/runtime.mjs';
import {maxFrameAgeMs} from '../../FlagDive/plugins/robot/index.mjs';
import {project,PickTargetError} from './camera.mjs';
import {acquire} from './transfer.mjs';

const axis={type:'integer',minimum:0,maximum:1000};
const tool=(name,description,properties)=>({name,description,parameters:{
  type:'object',properties,required:Object.keys(properties),additionalProperties:false
}});
const tools=[
  tool('pick','Requires open gripper. Approach, close and lift at the parcel center in the current image. Use 0..1000 coordinates.',{x:axis,y:axis}),
  tool('place','Requires closed gripper. Carry to the requested bin and open the gripper.',{bin:{type:'string',enum:['A','B','C']}})
];
export const bins=Object.freeze({A:-270,B:0,C:270});

export function createSkills({moving,now,tick,refine}){
  const pi=createRuntime({plugins:[{id:'arm-skill',label:'E4 skills',tools:()=>tools}]});
  async function invoke({frame,capture,dispatch,step,choice,jpeg,id,model,deadline,track,deposit}){
    const {name,args}=choice;
    choice.motion=[];
    return pi.dispatch({name,args,id,model,signal:new AbortController().signal,execute:async validated=>{
      let last;
      async function send(command,params,observed){
        deadline();
        // A live tracker supplies the observation that actually guided
        // the move. A single-frame pick keeps its original decision frame.
        const source=observed??(last?capture():frame);
        const entry={name:command,args:params};
        choice.motion.push(entry);
        last=await dispatch({id:id+'.'+choice.motion.length,name:command,args:params,frame:source.frame});
        entry.applied=true;
      }
      const move=(x,y,z,observed)=>send('robot_move',{x,y,z},observed);
      if(name==='pick'){
        if(frame.closed)throw Error('Pick requires open gripper');
        const aim=track?track(validated):async()=>{
          const point=refine?await refine(jpeg,validated,Boolean(choice.beltPoint)):validated;
          if(refine)choice.refined=point;
          const {x,y}=project(point);
          // Reject before the first dispatch. Pi still checks at commit time.
          const age=now()-frame.captured_ms;
          if(Number.isFinite(age)&&age>maxFrameAgeMs)throw new PickTargetError('Stale robot frame');
          return {frame,x:x+(moving?51:0),y};
        };
        await acquire({capture,move,send,now,async waitUntil(time){
          while(now()<time){deadline();capture();await tick()}
        }},aim);
      }else{
        if(!frame.closed)throw Error('Place requires closed gripper');
        if(validated.bin!==step.bin)throw Error('Bin not authorized');
        if(deposit)await deposit(step,{move,send,frame});
        else{
          const x=bins[validated.bin];
          await move(x,-360,240);
          await move(x,-360,80);
          await send('robot_grip',{closed:false});
        }
      }
      return last;
    }});
  }
  return {declarations:pi.declarations,invoke};
}
