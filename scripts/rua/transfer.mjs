import {TaskState} from '../../FlagDive/solo/task-state.cjs';
import {createRobot} from '../../FlagDive/plugins/robot/index.mjs';
import {project,PickTargetError} from './camera.mjs';
import {e4Driver} from './e4.mjs';

// Fixed overhead camera, horizontal belt, known parcel height and speed.
// Keep these controller assumptions separate from the point predictor.
const bin={x:-270,y:-360,z:80}; // A
export const mixedScenes=[[32,1800],[33,2100],[34,2300],[37,2500]];
function wait(game,ticks){
  for(let i=0;i<ticks;i++)game.tick();
}

export function prepare(game,ticks,moving,clearView=false){
  // Optional fixture pose. Move clear before the first parcel spawns.
  if(clearView)game.input({drag:[-.15,.02],grip:false});
  wait(game,ticks);
  if(!moving)game.cfg={...game.cfg,speed:0};
  wait(game,50);
}

export async function transfer({game,color,moving,camera,predict,row}){
  const seenAt=Math.round(game.t*1000);
  const started=performance.now();
  const jpeg=await camera();
  return runPick({game,color,row,aim:async({capture,now})=>{
    const frame=capture();
    if(frame.captured_ms!==seenAt)throw Error('Camera out of sync');
    const prediction=await predict({color,jpeg});
    row.wall_ms=Math.round(performance.now()-started);
    row.age_ms=now()-seenAt;
    row.frames=prediction.frames;
    row.point=prediction.point;
    const target=project(row.point);
    return {frame,x:target.x+(moving?51:0),y:target.y};
  }});
}

export async function acquire({capture,move,send,now,waitUntil},aim){
  const {frame,x,y}=await aim({capture,move,now,waitUntil});
  if(Math.abs(x)>550||Math.abs(y+50)>55)throw new PickTargetError('Point outside pickup area');
  const started=now();
  await move(x,y,240,frame);
  // 1 s to approach plus ~700 ms to make contact at 30 mm/s.
  await waitUntil(started+1000);
  await move(x,y,122);
  await send('robot_grip',{closed:true});
  await move(x,y,240);
}

export async function runPick({game,color,row,clock,aim,driver=e4Driver(game,undefined,clock)}){
  const robot=createRobot({driver});
  const task=new TaskState({plan:[{kind:'transfer',bin:'A'}]});
  let serial=0;
  const execute=async(step,{capture,dispatch})=>{
    async function waitUntil(time){
      while(driver.now()<time){
        if(clock)await clock.beforeTick();
        if(game.report)throw Error('Simulation ended');
        game.tick();
      }
    }
    function send(name,args,source=capture()){
      return dispatch({id:String(++serial),name,args,frame:source.frame});
    }
    const move=(x,y,z,source)=>send('robot_move',{x,y,z},source);
    await acquire({capture,move,send,now:driver.now,waitUntil},aim);
    await move(bin.x,bin.y,240);
    await send('robot_move',bin);
    await send('robot_grip',{closed:false});
    await waitUntil(driver.now()+500);
  };
  function allowRelease(step,live){
    return step.bin==='A'&&live.closed&&[bin.x,bin.y,bin.z].every((v,i)=>Math.abs(live.tip_mm[i]-v)<4);
  }
  await robot.run({task,generation:task.generation,index:0,model:'fixed-controller',
    execute,allowRelease,verify:()=>scoreTransfer(game,color,row)});
}

// Resolve item identity and retention only after all motion has ended.
// The E4 judge emits a release when finger contacts are lost for >150 ms.
export function scoreTransfer(game,color,row,destination='A'){
  const items=game.items.slice(0,2);
  const target=items.findIndex(item=>item.color===color);
  if(items.length!==2||target<0||items[0].color===items[1].color)throw Error('Ambiguous fixture');
  const events=game.events;
  const lift=events.findIndex(e=>e.type==='lift');
  const open=events.findIndex(e=>e.type==='grip'&&!e.closed);
  const release=events.findIndex(e=>e.type==='release');
  row.picked=items[events[lift]?.item]?.color??null;
  row.lift=lift>=0&&events[lift].item===target;
  row.retained=row.lift&&open>lift&&release>open&&events[release].item===target;
  row.settled=game.settled[target];
  return row.retained&&game.held===null&&row.settled===destination;
}
