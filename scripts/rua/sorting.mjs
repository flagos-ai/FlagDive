// Custom two-parcel experiment. Only the host binds the active item.
// A change to deposit 0 must preserve the identity and destination of deposit 1.
import assert from 'node:assert/strict';
import {TaskState} from '../../FlagDive/solo/task-state.cjs';
import {createRobot} from '../../FlagDive/plugins/robot/index.mjs';
import {armInterrupt,applyInstruction} from '../../FlagDive/plugins/robot/interrupt.mjs';
import {e4Driver} from './e4.mjs';
import {acquire} from './transfer.mjs';

export const cases={transit:'C',before_open:'B',after_release:'C',after_settlement:'B',pause:'pause'};
const binPose=({bin,item})=>[({A:-270,B:0,C:270})[bin]+(item?35:-35),-360,80];

export async function sortPair({game,clock,when,pcm,interpret,aim,row,destinations=['A','A'],unconfirmed=false}){
  const plan=[0,1].flatMap(item=>[{kind:'pick',item},{kind:'deposit',item,bin:destinations[item]}]);
  const task=new TaskState({plan});
  const original=task.snapshot().steps;
  let phase,serial=0,ticket,feed,start,packet=0,pausedAt,blocked=false;
  const driver=e4Driver(game,()=>poll(),clock);
  const now=driver.now;
  const time=clock?()=>performance.now():now;
  const sinceOnset=()=>Math.round(time()-ticket.onset);
  const robot=createRobot({driver,note:(type,data)=>{
    if(type!=='robot.command')return;
    if(blocked||data.generation!==task.generation)row.stale++;
    if(ticket&&row.resume_ms===undefined)row.resume_ms=sinceOnset();
  }});
  row.stale=0;
  function confirmed({item,bin}){
    return game.settled[item]===bin&&game.held!==item;
  }
  function withheld(step){
    return unconfirmed&&step.kind!=='pick'&&step.item===0&&confirmed(step);
  }
  function readback(step){
    const {kind,item,bin}=step;
    if(kind==='pick')return game.lifts.includes(item)?'confirmed':'unknown';
    if(confirmed(step))return withheld(step)?'unknown':'confirmed';
    return game.held===item&&game.closed?'absent':'unknown';
  }
  function poll(){
    if(!feed||ticket)return;
    if(start===undefined){
      if(phase!==when&&!(when==='pause'&&phase==='transit'))return;
      start=time();
    }
    if(time()-start<(packet+1)*20)return;
    const offset=packet*640;
    if(offset+640>pcm.length)throw Error('No speech onset');
    ticket=feed(pcm.subarray(offset,offset+640),start+packet*20);
    packet++;
    if(ticket){
      blocked=true;
      pausedAt=now();
      row.block_ms=sinceOnset();
      row.at_block=readback(plan[1]);
      driver.hold();
    }
  }
  async function tick(){
    if(clock)await clock.beforeTick();
    if(game.report)throw Error('Simulation ended');
    game.tick();
    poll();
  }
  async function waitUntil(deadline){
    while(now()<deadline)await tick();
  }
  async function dwell(){
    while(!ticket)await tick();
  }
  async function execute(step,{capture,dispatch}){
    const send=(name,args,source=capture())=>dispatch({id:String(++serial),name,args,frame:source.frame});
    const move=(x,y,z,frame)=>send('robot_move',{x,y,z},frame);
    if(step.kind==='pick'){
      phase='pick';
      if(step.item){
        const [x,y]=capture().tip_mm.map(Math.round);
        await move(x,y,240);
        await move(-150,20,300);
      }
      return acquire({capture,move,send,now,waitUntil},aim(step.item));
    }
    const [x,y,z]=binPose(step);
    const [tx,ty,tz]=capture().tip_mm;
    if(tz<230)await move(Math.round(tx),Math.round(ty),240);
    phase='transit';
    await move(x,y,240);
    phase='lower';
    await move(x,y,z);
    if(!ticket&&when==='before_open'){
      phase='before_open';
      await dwell();
      return;
    }
    phase='opening';
    await send('robot_grip',{closed:false});
    if(!ticket&&when==='after_release'){
      assert.equal(game.held,null);
      assert.equal(readback(step),'unknown');
      phase='after_release';
      await dwell();
      return;
    }
    await waitUntil(now()+500);
  }
  const attempt=()=>({task,generation:task.generation,index:task.snapshot().next,model:'fixed-controller',
    execute,verify:step=>{
      if(readback(step)==='confirmed')return true;
      if(withheld(step))throw Error('Unconfirmed placement');
      return false;
    },
    allowRelease:(step,live)=>step.kind==='deposit'&&live.closed&&
      binPose(step).every((v,i)=>Math.abs(v-live.tip_mm[i])<4)});
  await robot.run(attempt());
  assert.equal(game.held,0);
  feed=armInterrupt(task,1,0);
  const old=attempt();
  if(when==='after_settlement'){
    await robot.run(old);
    phase='after_settlement';
    await dwell();
  }else{
    await assert.rejects(robot.run(old),/Superseded|paused/);
  }
  assert(ticket,'Missed interruption');
  const held=game.held,closed=game.closed;
  await tick();
  assert.equal(game.commands.drag,undefined);
  assert.equal(game.commands.v,undefined);
  assert.equal(game.closed,closed);
  row.ack_ms=sinceOnset();
  assert.equal(now(),pausedAt+10);
  await assert.rejects(robot.run(old),/Superseded/);
  row.stale_rejected=true;
  if(row.at_block==='unknown'){
    await assert.rejects(task.resume({generation:ticket.generation,authorized:true,readback}),/still unknown/);
    row.uncertain_blocked=true;
  }
  const decide=async(restart=false)=>{
    let result;
    try{result=await interpret(restart,restart?time():start)}
    finally{
      row.after_listen=readback(plan[1]);
      row.status_after_listen=task.snapshot().status;
    }
    row.decisions.push(result);
    if(restart&&result.intent!=='resume')throw Error('Expected explicit resume');
    if(held!==null)assert(game.closed&&game.held===held,'Lost grip while paused');
    return applyInstruction(task,ticket,result.intent,readback);
  };
  row.decisions=[];
  row.disposition=await decide();
  if(row.disposition==='paused'){
    assert.equal(task.snapshot().status,'paused');
    if(row.decisions[0].intent!=='pause'||when!=='pause')throw Error('Awaiting explicit resume');
    await waitUntil(now()+500);
    row.disposition=await decide(true);
    if(row.disposition!=='resumed')throw Error('Expected explicit resume');
  }
  blocked=false;
  const revised=task.snapshot();
  assert.equal(revised.steps[3].step_id,original[3].step_id);
  if(row.disposition==='too_late'){
    assert.equal(revised.steps[1].step_id,original[1].step_id);
    assert.equal(revised.steps[1].state,'confirmed');
  }
  while(task.snapshot().status==='active')await robot.run(attempt());
  const released=game.events.filter(e=>e.type==='release').map(e=>e.item);
  row.bins=game.settled.slice(0,2);
  row.duplicates=released.length-new Set(released).size;
  const expected=[['transit','before_open'].includes(when)?cases[when]:destinations[0],destinations[1]];
  row.incorrect=row.bins.filter((bin,i)=>bin!==expected[i]).length;
  const complete=task.snapshot().status==='complete';
  row.false_completion=Number(complete&&(row.incorrect>0||game.held!==null||released.length!==2));
  assert.deepEqual(released,[0,1]);
  assert.equal(game.events.filter(e=>e.type==='grip'&&!e.closed).length,2);
  assert(complete&&!row.incorrect&&!row.stale&&!row.false_completion);
  assert.equal(row.decisions[0].intent,cases[when]);
}
