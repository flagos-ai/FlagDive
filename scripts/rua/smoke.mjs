// Controller diagnostics only. Uses privileged fixture data, never an Arena score.
import assert from 'node:assert/strict';
import {parseArgs} from 'node:util';
import {TaskState} from '../../FlagDive/solo/task-state.cjs';
import {createRobot} from '../../FlagDive/plugins/robot/index.mjs';
import {loadE4,e4Driver,revision} from './e4.mjs';

const cases=['baseline','pause','transit','before_open','after_open','after_settlement','lost_reply'];
const {values}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  suite:{type:'boolean',default:false}
}});
const create=await loadE4(values.root);
function wait(game,ticks){
  for(let i=0;i<ticks;i++)game.tick();
}

// Estimate the intercept from two simulator samples. Only this scripted fixture and
// the independent judge may inspect items, the belt, bins and contact state.
async function pick(game,tools,driver){
  while(!game.spawned&&game.t<10)game.tick();
  assert.equal(game.spawned,1);
  wait(game,150);
  const x0=game.position(0)[0];
  wait(game,50);
  const [x,y]=game.position(0),vx=(x-x0)/.5;
  const start=driver.now();
  const intercept=Math.round(1000*(x+vx*1.7));
  await tools.move(intercept,Math.round(1000*y),240);
  wait(game,(start+1000-driver.now())/10);
  await tools.move(intercept,Math.round(1000*y),122);
  await tools.grip(true);
  return tools.move(intercept,Math.round(1000*y),240);
}

async function scenario(game,when){
  const task=new TaskState({plan:[{kind:'pick'},{kind:'deposit',bin:'A'}]});
  let phase='pick',serial=0,interrupted=false;
  function interrupt(){
    interrupted=true;
    task.pause();
  }
  const driver=e4Driver(game,(name,tick)=>{
    if(interrupted)return;
    if(phase==='transit'&&['transit','pause'].includes(when)&&tick===30)interrupt();
    if(phase==='opening'&&when==='after_open'&&tick===1)interrupt();
  });
  let commands=0,staleRejected=false,heldDuringPause=null;
  const robot=createRobot({driver,note:type=>{if(type==='robot.command')commands++}});
  const judge=({kind,bin})=>{
    if(kind==='pick')return game.lifts.includes(0)?'confirmed':'unknown';
    if(game.held===null&&game.settled[0]===bin)return 'confirmed';
    if(game.held===0&&game.closed)return 'absent';
    return 'unknown';
  };
  const binPose=bin=>[Math.round(1000*game.info.layout.bin_x['ABC'.indexOf(bin)]),
    Math.round(1000*game.info.layout.bin_y),80];
  function allowRelease(step,live){
    return step.kind==='deposit'&&live.closed&&
      binPose(step.bin).every((v,i)=>Math.abs(live.tip_mm[i]-v)<4);
  }
  async function execute(step,{capture,dispatch}){
    const send=(name,args)=>dispatch({name,args,id:String(++serial),frame:capture().frame});
    const tools={
      move:(x,y,z)=>send('robot_move',{x,y,z}),
      grip:closed=>send('robot_grip',{closed})
    };
    if(step.kind==='pick')return pick(game,tools,driver);
    assert.equal(game.held,0);
    const [x,y,z]=binPose(step.bin);
    // Lift in place before moving sideways after a low-altitude interruption.
    const [tx,ty,tz]=capture().tip_mm;
    if(tz<230)await tools.move(Math.round(tx),Math.round(ty),240);
    phase='transit';
    await tools.move(x,y,240);
    phase='lower';
    await tools.move(x,y,z);
    if(!interrupted&&when==='before_open')interrupt();
    phase='opening';
    const receipt=await tools.grip(false);
    wait(game,50);
    if(when==='after_settlement')interrupt();
    if(when==='lost_reply')throw Error('Lost deposit receipt');
    return receipt;
  }
  const next=()=>({task,generation:task.generation,index:task.snapshot().next,model:'scripted',
    execute,allowRelease,verify:step=>judge(step)==='confirmed'});
  await robot.run(next());
  assert.equal(game.held,0);
  const oldAttempt=next();
  if(when==='baseline')await robot.run(oldAttempt);
  else{
    await assert.rejects(robot.run(oldAttempt),when==='lost_reply'?/Lost deposit receipt/:/paused|Superseded/);
    assert.equal(task.snapshot().steps[1].state,'unknown');
    const issued=commands;
    await assert.rejects(robot.run(oldAttempt),/Superseded/);
    assert.equal(commands,issued);
    staleRejected=true;
    if(['pause','transit','before_open'].includes(when)){
      for(let i=0;i<50;i++){
        game.tick();
        assert(game.closed&&game.held===0,'Lost item while paused');
      }
      heldDuringPause=true;
    }
    const resume={generation:task.generation,authorized:true,readback:judge};
    if(when==='after_open'){
      // Do not replace an in-flight release, even when contact hasn't cleared.
      await assert.rejects(task.resume(resume),/still unknown/);
      wait(game,100);
    }
    if(when==='lost_reply'||when==='pause')await task.resume(resume);
    else{
      const change=task.control({...resume,kind:'revise',from:1,remove:1,steps:[{kind:'deposit',bin:'C'}]});
      if(['after_open','after_settlement'].includes(when))await assert.rejects(change,/cannot be replaced/);
      else await change;
    }
    if(task.snapshot().status==='active')await robot.run(next());
  }
  const releases=game.events.filter(e=>e.type==='grip'&&!e.closed).length;
  assert.equal(game.events.filter(e=>e.type==='release'&&e.item===0).length,1);
  const bin=game.settled[0];
  assert.equal(task.snapshot().status,'complete');
  assert.equal(releases,1);
  assert.equal(game.held,null);
  assert.equal(bin,['transit','before_open'].includes(when)?'C':'A');
  return {bin,releases,revision:task.generation,commands,staleRejected,heldDuringPause,sim_ms:driver.now()};
}

let failed=0,total=0;
for(const level of values.suite?[1,2,3,4,5]:[1]){
  for(const seed of values.suite?[7,11,17,23]:[7]){
    for(const when of cases){
      const row={track:'scripted-e4',level,seed,when};
      total++;
      let game;
      try{
        game=await create({level,seed});
        console.log(JSON.stringify({...row,...await scenario(game,when),ok:true}));
      }catch(e){
        failed++;
        console.log(JSON.stringify({...row,ok:false,error:e.message}));
        if(!values.suite)console.error(e.stack?.slice(0,600));
      }finally{game?.dispose()}
    }
  }
}
console.error(JSON.stringify({revision,total,failed}));
if(failed)process.exitCode=1;
