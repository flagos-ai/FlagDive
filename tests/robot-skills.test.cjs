'use strict';
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
let createRobot,createSkills,operate;
before(async()=>{
  ({createRobot}=await import('../FlagDive/plugins/robot/index.mjs'));
  ({createSkills}=await import('../scripts/rua/skills.mjs'));
  ({operate}=await import('../scripts/rua/autonomy.mjs'));
});

const pick={name:'pick',args:{x:500,y:500}};
const place={name:'place',args:{bin:'A'}};
function fixture({moving=false,refine,drift=false,verified=true}={}){
  const state={tip:[-150,20,300],closed:false,opening:40,captured_ms:0};
  const calls=[],row={},requests=[];
  const driver={
    now:()=>state.captured_ms,read:()=>state,hold(){},
    async apply(name,args,guard){
      guard();
      calls.push([name,args]);
      if(name==='robot_move')state.tip=[args.x,args.y,args.z];
      else state.closed=args.closed;
      if(drift&&calls.length===6)state.tip[0]=0;
      state.captured_ms+=10;
    }
  };
  const skills=createSkills({moving,refine,now:driver.now,tick(){state.captured_ms+=10}});
  const run=plan=>operate({arm:'skill',color:'red',moving,row,robot:createRobot({driver}),skills,
    camera:async()=>Buffer.from('camera'+driver.now()).toString('base64'),
    propose:async input=>{
      requests.push(input);
      const next=plan[requests.length-1];
      if(!next)throw Error('No next proposal');
      return {...next,frames:2};
    },verify:()=>verified,settle(){}});
  return {run,state,requests,row,calls};
}

test('two independent proposals, seven guarded commands and a fresh second image',async()=>{
  const f=fixture({moving:true});
  await f.run([pick,place]);
  assert.equal(f.row.calls,2);
  assert.equal(f.calls.length,7);
  assert.deepEqual(f.calls[0],['robot_move',{x:51,y:-50,z:240}]);
  assert.deepEqual(f.calls[6],['robot_grip',{closed:false}]);
  assert.notEqual(f.requests[0].jpeg,f.requests[1].jpeg);
  assert.match(f.requests[1].taskPrompt,/CLOSED/);
  assert.deepEqual(f.requests.map(r=>r.tools.map(t=>t.name)),[['pick','place'],['pick','place']]);
  assert.deepEqual(f.row.steps.map(s=>s.motion.length),[4,3]);
});

test('the host cannot insert place, accept another bin or repeat pick while closed',async()=>{
  for(const [plan,reason] of [
    [[pick],/No next/],[[pick,pick],/open gripper/],
    [[pick,{name:'place',args:{bin:'B'}}],/Bin not authorized/]
  ]){
    const f=fixture();
    await assert.rejects(f.run(plan),reason);
    assert.equal(f.calls.length,4);
    assert.equal(f.state.closed,true);
  }
});

test('invalid skill or unsafe point leaves the world untouched',async()=>{
  for(const action of [place,{name:'robot_move',args:{x:0,y:0,z:120}},
    {name:'pick',args:{x:500,y:0}},{name:'pick',args:{x:500,y:500,id:2}},
    {name:'pick',args:{x:'500',y:500}}]){
    const f=fixture();
    await assert.rejects(f.run([action]));
    assert.equal(f.calls.length,0);
  }
});

test('centering cannot renew a stale decision frame',async()=>{
  const f=fixture({refine:async(jpeg,point)=>{f.state.captured_ms+=201;return point}});
  await assert.rejects(f.run([pick]),/Stale robot frame/);
  assert.equal(f.calls.length,0);
});

test('place needs live authorization and independently verified retention',async()=>{
  const drift=fixture({drift:true});
  await assert.rejects(drift.run([pick,place]),/Release not authorized/);
  assert.equal(drift.calls.length,6);
  assert.equal(drift.state.closed,true);
  const miss=fixture({verified:false});
  await assert.rejects(miss.run([pick,place]),/Effect not verified/);
  assert.equal(miss.row.commands,2);
});

test('speech invalidates a place in motion and only a fresh revision may release',async()=>{
  const {TaskState}=require('../FlagDive/solo/task-state.cjs');
  const {armInterrupt,applyInstruction}=await import('../FlagDive/plugins/robot/interrupt.mjs');
  const task=new TaskState({plan:[{kind:'deposit',item:0,bin:'A'},{kind:'deposit',item:1,bin:'A'}]});
  const next=task.snapshot().steps[1].step_id;
  const feed=armInterrupt(task,0,0);
  const state={tip:[0,-50,240],closed:true,opening:40,captured_ms:0};
  const calls=[];
  let ticket;
  const robot=createRobot({driver:{
    now:()=>state.captured_ms,read:()=>state,hold(){assert.equal(state.closed,true)},
    async apply(name,args,guard){
      calls.push({name,args});
      state.captured_ms+=10;
      if(!ticket){
        feed(Buffer.alloc(640,32),0);
        ticket=feed(Buffer.alloc(640,32),20);
        guard();
      }
      if(name==='robot_move')state.tip=[args.x,args.y,args.z];
      else state.closed=args.closed;
    }
  }});
  const skills=createSkills({});
  const run=(generation,bin)=>robot.run({task,generation,index:0,model:'test',
    execute:(step,{capture,dispatch})=>skills.invoke({
      step,capture,dispatch,frame:capture(),id:'p'+generation,model:'test',deadline(){},
      choice:{name:'place',args:{bin}}
    }),
    allowRelease:(step,live)=>step.bin==='C'&&live.tip_mm[0]===270,verify:()=>!state.closed
  });
  await assert.rejects(run(0,'A'),/Superseded|paused/);
  assert.equal(calls.length,1);
  assert.equal(state.closed,true);
  await assert.rejects(applyInstruction(task,ticket,'C',()=> 'unknown'),/still unknown/);
  assert.equal(await applyInstruction(task,ticket,'C',()=> 'absent'),'redirected');
  await assert.rejects(run(0,'A'),/Superseded/);
  await run(task.generation,'C');
  assert.deepEqual(calls.map(c=>c.args.x??c.args.closed),[-270,270,270,false]);
  assert.equal(task.snapshot().steps[1].step_id,next);
  assert.equal(task.snapshot().confirmed,1);
});

test('three-way report aligns all fixtures and keeps assistance and failures separate',async()=>{
  const {summarize}=await import('../scripts/rua/skill-report.mjs');
  const base=require('../docs/rua-autonomous.json');
  const raw=require('../docs/rua-skills.json');
  const centered=require('../docs/rua-skills-centered.json');
  const result=summarize(base,raw.toReversed());
  assert.deepEqual(result.map(r=>[r.pairs,r.gui.successes,r.native.successes,r.skill.successes]),
    [[6,0,4,3],[6,0,3,2],[12,0,7,5]]);
  assert.deepEqual(result[2].skill,{successes:5,lifts:5,calls:20});
  assert.deepEqual(summarize(base,centered)[2].skill,{successes:8,lifts:9,calls:21});
  assert.throws(()=>summarize(base,raw.slice(1)),/unmatched/);
  assert.throws(()=>summarize(base,[centered[0],...raw.slice(1)]),/mixed/);
  const changed=structuredClone(raw);
  changed[0].image=changed[0].skill.steps[0].image='different';
  assert.throws(()=>summarize(base,changed),/mismatched/);
  assert.throws(()=>summarize(base,[...raw,changed[0]]),/duplicate/);
  const bad=structuredClone(raw);
  bad[0].skill.lift=false;
  assert.throws(()=>summarize(base,bad),/malformed/);
});
