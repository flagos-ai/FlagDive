// Only the public calibration, proprioception and previous accepted commands
// cross this boundary. No object coordinates, phase hints or judge feedback.
import {createHash} from 'node:crypto';
import {TaskState} from '../../FlagDive/solo/task-state.cjs';
import {model} from '../../FlagDive/solo/realtime.cjs';
import {checkGripPoint,plausibleGap,skillPlanner} from './skill-planner.mjs';
import {bins} from './skills.mjs';
import {fullPoint} from './innata-client.mjs';

export const limits={decisions:12,simulation_ms:15000,wall_ms:60000};
export const digest=jpeg=>createHash('sha256').update(jpeg,'base64').digest('hex');
// JSON serializes both signed zeros as 0. Match the persisted observation.
const mm=value=>Math.round(value)+0;

export function instruction(arm,color,moving,frame,steps){
  const controls=arm==='skill'?
    'pick(x,y) requires an open grip and lifts at image coordinates 0..1000. place(bin) requires a closed grip and deposits in the requested bin. Closure alone does not prove a lift.':
    arm==='native'?
    'Use robot_move for absolute tip XYZ in mm. robot_grip closed=true closes, false opens.':
    'drag_to uses image coordinates 0..1000. Hold for ticks (horizontal speed up to 5.5 mm/tick). key_hold W raises or S lowers 2.2 mm/tick. press_space toggles the grip.';
  const history=steps.map(s=>s.name+' '+JSON.stringify(s.args)).join(', ')||'none';
  return [
    'Pick up the '+color+' parcel, lift it clear and deposit it in bin A. Choose exactly ONE next tool call.',
    'Top view spans X -640 to 640 mm left to right, Y 270 to -370 mm top to bottom. Image coordinates run from (0,0) to (1000,1000).',
    'Belt Y=-50, grasp height Z=122, travel height Z=240. Bin A center XYZ=(-270,-360,80) mm, image (289,984). Only open near this bin.',
    'One tick is 10 ms. The belt '+(moving?'moves right 30 mm/s':'is stopped')+'. Physics pauses while you think.',
    controls,
    'Current tip XYZ mm '+JSON.stringify(frame.tip_mm.map(mm))+', commanded closed='+frame.closed+
      ', finger gap mm='+mm(frame.opening_mm)+'.',
    'Previous actions: '+history+'. Remaining calls: '+(limits.decisions-steps.length)+'.',
    ...(arm==='skill'?['Gripper state now: '+(frame.closed?'CLOSED':'OPEN')+'. Check the tool preconditions before choosing.']:[]),
    'Decide from the latest picture. Do not repeat completed actions.'
  ].join('\n');
}

export function releaseAllowed(step,frame,bin='A'){
  const [x,y,z]=frame.tip_mm;
  return step.bin===bin&&frame.closed&&Math.abs(x-bins[bin])<=65&&Math.abs(y+360)<=65&&z>=40&&z<=150;
}

// The one-step session receives a proposal receipt only. Commit through the
// task-bound Pi dispatcher with the ORIGINAL frame after the session drains.
export async function operate({arm,color,moving,robot,skills,camera,propose,verify,settle,row,
  now=()=>performance.now(),planner=false,bin='A',beltView,gripView}){
  if((arm==='skill')!==Boolean(skills))throw Error('Mismatched skill capability');
  if(planner&&!skills)throw Error('Planner requires skills');
  if(gripView&&!planner)throw Error('Grip view requires planner');
  if(typeof bin!=='string'||!Object.hasOwn(bins,bin)||(!planner&&bin!=='A'))throw Error('Invalid destination');
  const policy=planner?skillPlanner({skills,color,bin,moving,front:!!gripView}):null;
  const task=new TaskState({plan:[{kind:'transfer',bin}]});
  const start=now(),steps=row.steps=[];
  row.calls=0;
  row.commands=0;
  const deadline=()=>{
    if(now()-start>=limits.wall_ms)throw Error('Wall timeout');
  };
  async function execute(step,{capture,dispatch}){
    while(steps.length<limits.decisions){
      deadline();
      const frame=capture();
      const front=!!gripView&&frame.closed;
      const cropped=Boolean(policy?.needsBelt&&beltView);
      const {taskPrompt,tools}=policy?.request(frame,steps,cropped)??
        {taskPrompt:instruction(arm,color,moving,frame,steps),tools:(skills??robot).declarations};
      let jpeg;
      if(front){
        let grip;
        try{grip=await gripView(frame)}
        catch(error){
          // Capture new arm state and pixels before proposing any action.
          policy.retryGripView(error);
          row.missedGripFrame=frame.frame;
          continue;
        }
        const point=grip?.point;
        checkGripPoint(point);
        row.gripPoint=point;
        jpeg=grip.jpeg;
      }else jpeg=await camera();
      const image=cropped?await beltView(jpeg):jpeg;
      const choice={image:digest(jpeg),at_ms:frame.captured_ms,tip:frame.tip_mm.map(mm),
        closed:frame.closed,gap:mm(frame.opening_mm)};
      steps.push(choice);
      if(policy)choice.frame=frame.frame;
      if(front)choice.view='front';
      if(cropped)choice.beltImage=digest(image);
      deadline();
      row.calls++;
      const t=now();
      const {name,args,frames}=await propose({jpeg:image,arm:policy?'planner':arm,tools,taskPrompt});
      Object.assign(choice,{name,args,frames,decision_ms:Math.round(now()-t)});
      if(cropped&&name==='pick'){
        choice.beltPoint=args;
        choice.args={...args,...fullPoint(args)};
      }
      deadline();
      const id=String(steps.length);
      const receipt=skills?
        await (policy??skills).invoke({id,choice,jpeg,model,frame,step,capture,dispatch,deadline}):
        await dispatch({id,name,args,frame:frame.frame});
      if(policy&&receipt===null)continue;
      choice.applied=true;
      row.commands++;
      if(frame.closed&&!receipt.observation.closed){
        await settle();
        return;
      }
    }
    throw Error('Decision limit');
  }
  try{
    await robot.run({task,generation:task.generation,index:0,model,execute,verify,
      allowRelease:(step,frame)=>releaseAllowed(step,frame,bin)&&(!gripView||plausibleGap(frame))});
  }finally{row.wall_ms=Math.round(now()-start)}
}
