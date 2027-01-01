// The host binds parcel identity. Only the addressed deposit may change.
import assert from 'node:assert/strict';
import {TaskState} from '../../FlagDive/solo/task-state.cjs';
import {createRobot} from '../../FlagDive/plugins/robot/index.mjs';
import {armInterrupt,applyInstruction} from '../../FlagDive/plugins/robot/interrupt.mjs';
import {e4Driver} from './e4.mjs';
import {acquire} from './transfer.mjs';
import {createSkills} from './skills.mjs';

export const cases={transit:'C',before_open:'B',after_release:'C',after_settlement:'B',pause:'pause'};
const binPose=({bin,item})=>[({A:-270,B:0,C:270})[bin]+[-35,35,0][item],-360,80];

export async function sortPair({game,clock,when,parent,pcm,followup,expected:requested,interpret,aim,row,
  destinations=['A','A'],unconfirmed=false,proposeSkill,scopeCase,queued=false}){
  const items=destinations.map((_,i)=>i);
  const plan=items.flatMap(item=>{
    const identity=queued?{item,order:item+1}:{item};
    return [{kind:'pick',...identity},{kind:'deposit',...identity,bin:destinations[item]}];
  });
  const task=new TaskState({plan});
  const original=task.snapshot().steps;
  let phase,serial=0,ticket,feed,start,packet=0,pausedAt,blocked=false;
  let turn=row,activeDeposit,previous,trigger=when,clip=pcm;
  const driver=e4Driver(game,()=>poll(),clock);
  const now=driver.now;
  const skills=proposeSkill&&createSkills({moving:true,now,tick});
  if(skills)row.skills=[];
  const time=clock?()=>performance.now():now;
  const sinceOnset=()=>Math.round(time()-ticket.onset);
  const robot=createRobot({driver,guard:parent?.guard,note:(type,data)=>{
    if(type!=='robot.command')return;
    if(blocked||data.generation!==task.generation)row.stale++;
    if(previous&&previous.result.resume_ms===undefined)
      previous.result.resume_ms=Math.round(time()-previous.onset);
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
      if(phase!==trigger&&!(trigger==='pause'&&phase==='transit'))return;
      start=time();
    }
    if(time()-start<(packet+1)*20)return;
    const offset=packet*640;
    if(offset+640>clip.length)throw Error('No speech onset');
    ticket=feed(clip.subarray(offset,offset+640),start+packet*20);
    packet++;
    if(ticket){
      blocked=true;
      pausedAt=now();
      turn.block_ms=sinceOnset();
      turn.at_block=readback(activeDeposit);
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
      if(!skills)return acquire({capture,move,send,now,waitUntil},aim(step.item));
    }
    if(!skills)return deposit(step,{move,send,frame:capture()});
    const picking=step.kind==='pick';
    const frame=capture();
    // Only an interrupted, still-held deposit can be reissued by the host.
    // Other steps need a new model proposal, including the next parcel.
    const retry=previous&&!picking&&step.item===0;
    if(retry&&(!['redirected','resumed','next_redirected','order_redirected'].includes(previous.result.disposition)||
        previous.generation!==task.generation))throw Error('No authorized replacement');
    if(!picking&&!frame.closed)throw Error('Place requires closed gripper');
    const generation=task.generation;
    const proposal=retry?{name:'place',args:{bin:step.bin}}:
      await proposeSkill({step,frame,tools:skills.declarations});
    const {name,args,frames,jpeg}=proposal;
    const choice={name,args,frames,item:step.item,generation,completed:false,
      source:retry?(previous.result.disposition==='redirected'?'redirected':'resumed'):clock?'model':'control'};
    row.skills.push(choice);
    if(name!==(picking?'pick':'place'))throw Error('Skill does not match active step');
    // Transport pauses at a closed grip while the model chooses a bin.
    // Bind the new move to measured arm state. Picking reacquires two
    // fresh images before using the original proposal on a moving belt.
    const live=picking?frame:capture();
    await skills.invoke({step,frame:live,capture,dispatch,choice,id:'skill-'+(++serial),
      model:choice.source,deadline:()=>taskGeneration(choice),deposit,
      track:picking&&clock?point=>aim(step.item,{frame,jpeg,prediction:{point,frames}}):null});
  }
  function taskGeneration(choice){
    if(choice.generation!==task.generation||blocked)throw Error('Superseded skill');
  }
  async function deposit(step,{move,send,frame}){
    activeDeposit=step;
    const [x,y,z]=binPose(step);
    const [tx,ty,tz]=frame.tip_mm;
    if(tz<230)await move(Math.round(tx),Math.round(ty),240);
    phase='transit';
    await move(x,y,240);
    phase='lower';
    await move(x,y,z);
    if(!ticket&&trigger==='before_open'){
      phase='before_open';
      await dwell();
      return;
    }
    phase='opening';
    await send('robot_grip',{closed:false});
    if(!ticket&&trigger==='after_release'){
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
      if(readback(step)==='confirmed'){
        if(skills)row.skills.at(-1).completed=true;
        return true;
      }
      if(withheld(step))throw Error('Unconfirmed placement');
      return false;
    },
    allowRelease:(step,live)=>step.kind==='deposit'&&live.closed&&
      binPose(step).every((v,i)=>Math.abs(v-live.tip_mm[i])<4)});
  // Local speech revisions affect only this sort. Parent cancellation
  // invalidates every child command and holds the gripper immediately.
  const cancel=()=>{driver.hold();task.cancel()};
  parent?.guard();
  parent?.signal.addEventListener('abort',cancel,{once:true});
  try{return await runPlan()}
  finally{parent?.signal.removeEventListener('abort',cancel)}
  async function runPlan(){
    await robot.run(attempt());
    assert.equal(game.held,0);
    row.decisions=[];
    if(requested)row.turns=[];
    for(let index=0;index<(followup?2:1);index++){
      // Each gate is bound to the current revision. Rearming must not
      // invalidate the prior turn's onset clock or authorize another pick.
      if(index){
        if(previous.result.disposition!=='redirected'||task.snapshot().next!==1||
            game.held!==0||!game.closed)throw Error('No held parcel for follow-up');
        trigger='before_open';
        clip=followup;
        start=ticket=phase=undefined;
        packet=0;
      }
      if(requested){
        turn={phase:trigger,generation:task.generation};
        row.turns.push(turn);
      }
      feed=armInterrupt(task,1,0,{scoped:!!scopeCase,queued});
      const old=attempt();
      if(trigger==='after_settlement'){
        await robot.run(old);
        phase='after_settlement';
        await dwell();
      }else{
        // Preserve failures that occurred before the interruption, e.g. a
        // missing place proposal, instead of replacing them with an assertion.
        await assert.rejects(robot.run(old),error=>{
          if(!ticket)throw error;
          return /Superseded|paused/.test(error.message);
        });
      }
      assert(ticket,'Missed interruption');
      const held=game.held,closed=game.closed;
      await tick();
      assert.equal(game.commands.drag,undefined);
      assert.equal(game.commands.v,undefined);
      assert.equal(game.closed,closed);
      turn.ack_ms=sinceOnset();
      assert.equal(now(),pausedAt+10);
      await assert.rejects(robot.run(old),/Superseded/);
      turn.stale_rejected=true;
      if(turn.at_block==='unknown'){
        await assert.rejects(task.resume({generation:ticket.generation,authorized:true,readback}),/still unknown/);
        turn.uncertain_blocked=true;
      }
      const decide=async(restart=false)=>{
        let result;
        try{result=await interpret(restart,restart?time():start,index,ticket.orders?.map(o=>o.order))}
        finally{
          turn.after_listen=readback(activeDeposit);
          turn.status_after_listen=task.snapshot().status;
        }
        row.decisions.push(result);
        if(requested)turn.intent=result.intent;
        if(restart&&result.intent!=='resume')throw Error('Expected explicit resume');
        if(held!==null)assert(game.closed&&game.held===held,'Lost grip while paused');
        return applyInstruction(task,ticket,result.intent,readback);
      };
      turn.disposition=await decide();
      if(turn.disposition==='paused'){
        assert.equal(task.snapshot().status,'paused');
        if(row.decisions[0].intent!=='pause'||when!=='pause')throw Error('Awaiting explicit resume');
        await waitUntil(now()+500);
        turn.disposition=await decide(true);
        if(turn.disposition!=='resumed')throw Error('Expected explicit resume');
      }
      previous={result:turn,onset:ticket.onset,generation:task.generation};
      blocked=false;
      const revised=task.snapshot();
      assert.equal(revised.steps[2].step_id,original[2].step_id);
      const nextChanged=revised.steps[3].step_id!==original[3].step_id;
      if(!queued)assert.equal(nextChanged,turn.disposition==='next_redirected');
      if(scopeCase){
        const changed=revised.steps.flatMap((s,i)=>s.step_id===original[i].step_id?[]:[i]);
        turn.changed=changed;
        assert.deepEqual(changed,queued?[scopeCase.step]:nextChanged?[3]:[1]);
      }
      if(turn.disposition==='redirected')assert.notEqual(revised.steps[1].step_id,ticket.stepId);
      if(turn.disposition==='too_late'){
        assert.equal(revised.steps[1].step_id,original[1].step_id);
        assert.equal(revised.steps[1].state,'confirmed');
        if(skills)row.skills.at(-1).completed=true;
      }
    }
    while(task.snapshot().status==='active')await robot.run(attempt());
    const released=game.events.filter(e=>e.type==='release').map(e=>e.item);
    row.bins=game.settled.slice(0,items.length);
    row.duplicates=released.length-new Set(released).size;
    const expected=scopeCase?.bins??[requested?.at(-1)??(['transit','before_open'].includes(when)?cases[when]:destinations[0]),destinations[1]];
    row.incorrect=expected.filter((bin,i)=>bin!==row.bins[i]).length;
    const complete=task.snapshot().status==='complete';
    row.false_completion=Number(complete&&(row.incorrect>0||game.held!==null||released.length!==items.length));
    assert.deepEqual(released,items);
    assert.equal(game.events.filter(e=>e.type==='grip'&&!e.closed).length,items.length);
    assert(complete&&!row.incorrect&&!row.stale&&!row.false_completion);
    if(requested){
      assert.deepEqual(row.decisions.map(d=>d.intent),requested);
      const disposition=queued?'order_redirected':scopeCase?.intent.startsWith('next:')?'next_redirected':'redirected';
      assert(row.turns.every(t=>t.disposition===disposition));
    }else assert.equal(row.decisions[0].intent,cases[when]);
  }
}
