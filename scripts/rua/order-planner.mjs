// Real-time E4 pilot. The host binds IDs to parcels in arrival order. The
// model selects a ready order after each verified transfer, never the bin.
import {TaskState} from '../../FlagDive/solo/task-state.cjs';
import {model} from '../../FlagDive/solo/realtime.cjs';
import {createRobot,maxFrameAgeMs} from '../../FlagDive/plugins/robot/index.mjs';
import {createSkills,bins} from './skills.mjs';
import {checkGripPoint,checkLiftedGrip,plausibleGap,skillPlanner} from './skill-planner.mjs';
import {visualAim} from './tracking.mjs';
import {PickTargetError} from './camera.mjs';

const validBin=bin=>typeof bin==='string'&&Object.hasOwn(bins,bin);
export function manifest(orders){
  if(!Array.isArray(orders)||!orders.length||orders.length>3)throw Error('Expected 1–3 E4 orders');
  const ids=new Set(),colors=new Set();
  return Array.from(orders,(o,item)=>{
    if(!Number.isSafeInteger(o?.id)||o.id<1||ids.has(o.id)||!validBin(o.bin)||
        !['red','blue'].includes(o.color)||Object.keys(o).length!==3)throw Error('Invalid order');
    if(item<2&&colors.has(o.color))throw Error('Ambiguous first arrivals');
    ids.add(o.id);
    colors.add(o.color);
    return {id:o.id,color:o.color,bin:o.bin,item};
  });
}

export function spokenRedirect(intent,pending,revision){
  const match=typeof intent==='string'&&/^order([1-9]\d*):([ABC])$/.exec(intent);
  if(!match||!pending.some(o=>o.id===Number(match[1])))throw Error('No authorized spoken redirect');
  return {id:Number(match[1]),bin:match[2],revision};
}

function selection(ready,done){
  const tool={name:'choose_order',description:'Select one visible pending order by ID.',
    parameters:{type:'object',properties:{id:{type:'integer',enum:ready.map(o=>o.id)}},
      required:['id'],additionalProperties:false}};
  return {arm:'orders',tools:[tool],taskPrompt:[
    'Choose the next order to pick. The belt moves right. Prioritize the parcel furthest right on the belt.',
    'Ignore the bins at the bottom. Only choose a pending order. Call choose_order once.',
    'Pending orders: '+ready.map(o=>o.id+' = '+o.color).join(', ')+'.',
    'Already delivered: '+(done.map(o=>o.id).join(', ')||'none')+'.'
  ].join('\n')};
}

// Capture, render and check the *current* grip twice. A place proposal
// based on an old crop cannot confer freshness on the next motor command.
async function inspect({capture,clock,gripView,color,now},previous){
  const view=await clock.during(async()=>{
    const frame=capture();
    checkLiftedGrip(frame);
    if(previous&&(!(frame.frame>previous.frame&&frame.captured_ms>previous.captured_ms)||
        Math.abs(previous.opening_mm-frame.opening_mm)>4||
        previous.tip_mm.some((v,i)=>Math.abs(v-frame.tip_mm[i])>5)))throw Error('Grip changed during decision');
    const {jpeg,point}=await gripView(frame,color);
    checkGripPoint(point);
    return {jpeg,point,frame};
  });
  const age=now()-view.frame.captured_ms;
  if(!Number.isFinite(age)||age<0||age>maxFrameAgeMs)throw Error('Stale grip evidence');
  return view;
}

export async function runOrders({orders,driver,tick,clock,camera,center,gripView,propose,
  verify,onLift,signal,row}){
  if(typeof verify!=='function')throw Error('Missing placement verifier');
  const pending=manifest(orders);
  const task=new TaskState({plan:pending.map(()=>({kind:'fulfill_order'}))});
  const now=driver.now;
  const skills=createSkills({moving:true,now,tick});
  const done=[],turns=row.turns=[];
  let revision=0,serial=0,active,pose;
  const guard=()=>{signal?.throwIfAborted()};
  const robot=createRobot({driver,guard});
  const cancel=()=>{task.cancel();driver.hold()};
  const id=()=>String(++serial);
  async function decide(request){
    guard();
    const result=await propose(request);
    guard();
    if(!request.tools.some(t=>t.name===result?.name))throw Error('Unexpected proposal');
    return result;
  }
  async function execute(_step,{capture,dispatch}){
    const turn={revision,choices:[],tracks:[]};
    turns.push(turn);
    const send=(x,y,z)=>dispatch({id:id(),name:'robot_move',args:{x,y,z},frame:capture().frame});
    if(done.length){
      const [x,y]=capture().tip_mm.map(Math.round);
      await send(x,y,240);
      await send(-150,20,300);
    }
    // The fixture withholds the third parcel until both initial ones clear.
    // Present by ID, independent of physical arrival order.
    const ready=pending.filter(o=>o.item<2||done.length>=2).sort((a,b)=>a.id-b.id);
    turn.eligible=ready.map(o=>o.id);
    const selected=await clock.during(async()=>decide({...selection(ready,done),jpeg:await camera()}));
    active=ready.find(o=>o.id===selected.args?.id);
    if(!active||Object.keys(selected.args).length!==1)throw Error('Order unavailable');
    const {color}=active;
    turn.id=active.id;
    const policy=skillPlanner({skills,color,bin:active.bin,moving:true,front:true,live:true});
    const common={capture,dispatch,model,deadline:guard};
    // The model chooses the pick. Only the tracker can issue a staging
    // move, and only after reacquiring the target on another RGB frame.
    for(;;){
      const track={};
      turn.tracks.push(track);
      const initial=await clock.during(async()=>{
        const frame=capture(),jpeg=await camera();
        const choice=await decide({...policy.request(frame,turn.choices),arm:'planner',jpeg});
        turn.choices.push(choice);
        return {frame,jpeg,choice};
      });
      const {frame,jpeg,choice}=initial;
      const receipt=await policy.invoke({...common,step:{kind:'pick'},frame,jpeg,choice,id:id(),
        track:point=>visualAim({clock,color,row:track,camera,reacquire:true,
          initial:{frame,jpeg,prediction:{point,frames:choice.frames}},
          async predict({jpeg}){
            const fresh=await decide({...policy.request(frame,turn.choices),arm:'planner',jpeg});
            track.replacement=fresh.args;
            return {point:fresh.args,frames:fresh.frames};
          },
          async center(image,anchor){
            try{return await center(image,anchor,false,color)}
            catch(error){
              if(track.views.length||!(error instanceof PickTargetError))throw error;
              track.wide=true;
              return center(image,anchor,true,color);
            }
          }})});
      if(receipt)break;
    }
    checkLiftedGrip(capture());
    // Trusted input at the post-lift boundary, before requesting a place.
    // Revision changes cannot retarget a previously confirmed order.
    if(onLift){
      const change=await clock.during(()=>onLift({id:active.id,revision,
        pending:pending.map(({id,color,bin})=>({id,color,bin}))}));
      guard();
      if(change!=null){
        const target=pending.find(o=>o.id===change.id);
        if(!target||change.revision!==revision||!validBin(change.bin))throw Error('Invalid order revision');
        target.bin=change.bin;
        turn.redirect={id:target.id,bin:target.bin,revision:++revision};
      }
    }
    const {bin}=active;
    const count=done.filter(o=>o.bin===bin).length;
    // The third 50 mm parcel must not land between two centers 70 mm apart.
    pose=[bins[bin]+[-35,35,0][count],count===2?-300:-360,80];
    turn.bin=bin;
    const sensor={capture,clock,gripView,color,now};
    const before=await inspect(sensor);
    const choice=await clock.during(()=>decide({...policy.request(before.frame,turn.choices,false,bin),
      arm:'planner',jpeg:before.jpeg}));
    turn.choices.push(choice);
    if(choice.name!=='place'||choice.args?.bin!==bin)throw Error('Placement withheld');
    const after=await inspect(sensor,before.frame);
    turn.grip=[before,after].map(v=>({frame:v.frame.frame,ms:v.frame.captured_ms,gap:v.frame.opening_mm,point:v.point}));
    await policy.invoke({...common,id:id(),choice,step:{kind:'deposit',bin},frame:after.frame,
      async deposit(_step,{move,send,frame}){
        const [x,y,z]=pose;
        await move(x,y,240,frame);
        await move(x,y,z);
        await send('robot_grip',{closed:false});
      }});
    const until=now()+500;
    while(now()<until){guard();await tick()}
    return {...active,revision};
  }
  try{
    guard();
    signal?.addEventListener('abort',cancel,{once:true});
    while(pending.length){
      active=pose=null;
      const result=await robot.run({task,generation:task.generation,index:done.length,model,execute,
        allowRelease:(_,live)=>!!pose&&plausibleGap(live)&&pose.every((v,i)=>Math.abs(v-live.tip_mm[i])<4),
        verify:(_,receipt)=>verify(structuredClone(receipt),structuredClone(done))});
      done.push(result);
      pending.splice(pending.indexOf(active),1);
    }
    return done;
  }finally{
    signal?.removeEventListener('abort',cancel);
    Object.assign(row,{status:task.snapshot().status,verified:structuredClone(done),revision});
  }
}
