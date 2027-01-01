'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {TaskState}=require('../FlagDive/solo/task-state.cjs');

async function fixture(guard){
  const {createRobot}=await import('../FlagDive/plugins/robot/index.mjs');
  const task=new TaskState({plan:[{kind:'deposit',bin:'A'}]});
  const writes=[],events=[];
  let now=0;
  const driver={
    now:()=>now,
    advance:ms=>{now+=ms},
    read:()=>({captured_ms:now,tip:[12,30,100],opening:42,closed:true,
      items:[{label:'private'}],held:0,score:17}),
    hold:()=>events.push('hold'),
    async apply(name,args,guard){
      guard();
      writes.push({name,args});
      now+=10;
    }
  };
  const robot=createRobot({driver,guard,note:type=>events.push(type)});
  const run=(execute,extra={})=>robot.run({task,generation:0,index:0,model:'scripted',
    execute:(_,api)=>execute(api),verify:()=>true,...extra});
  return {task,robot,driver,writes,events,run};
}
const move=(frame,id='one')=>({id,frame,name:'robot_move',args:{x:1,y:10,z:200}});
const open=frame=>({id:'release',frame,name:'robot_grip',args:{closed:false}});

test('robot tools are opt-in, Pi-validated and expose only proprioception',async()=>{
  const {robot,run,writes,events}=await fixture();
  assert.deepEqual(robot.declarations.map(t=>t.name),['robot_move','robot_grip']);
  let expired;
  const reply=await run(async({capture,dispatch})=>{
    expired=capture;
    const frame=capture();
    assert.deepEqual(frame,{frame:1,captured_ms:0,tip_mm:[12,30,100],opening_mm:42,closed:true});
    return dispatch(move(frame.frame));
  });
  assert.throws(expired,/Expired|Inactive/);
  assert.deepEqual(writes,[{name:'robot_move',args:move().args}]);
  assert(events.includes('pi.before')&&events.includes('pi.after'));
  assert.equal(reply.observation.captured_ms,10);
  assert.equal(reply.observation.items,undefined);
  assert.equal(reply.observation.score,undefined);
});

test('invalid coordinates, extra keys, type coercion and desktop calls never reach the driver',async()=>{
  for(const patch of [{x:601},{y:-501},{z:0},{x:'1'},{z:89.5},{bin:'C'},null]){
    const {run,writes}=await fixture();
    await assert.rejects(run(({capture,dispatch})=>{
      const call=move(capture().frame);
      if(patch)Object.assign(call.args,patch);
      else call.name='click';
      return dispatch(call);
    }),/validation|permission|disabled/);
    assert.deepEqual(writes,[]);
  }
});

test('host must explicitly authorize opening using a fresh read of the arm',async()=>{
  for(const permit of [undefined,()=>false]){
    const {run,writes}=await fixture();
    await assert.rejects(run(({capture,dispatch})=>dispatch(open(capture().frame)),
      {allowRelease:permit}),/not authorized/);
    assert.equal(writes.length,0);
  }
  const {run,writes}=await fixture();
  await run(({capture,dispatch})=>dispatch(open(capture().frame)),{
    allowRelease:(step,state)=>step.bin==='A'&&state.closed&&state.tip_mm[2]===100
  });
  assert.deepEqual(writes,[{name:'robot_grip',args:{closed:false}}]);
});

test('a parent revoked during the release check blocks the gripper command',async()=>{
  let valid=true;
  const {run,writes}=await fixture(()=>{if(!valid)throw Error('Order revoked')});
  await assert.rejects(run(({capture,dispatch})=>dispatch(open(capture().frame)),{
    allowRelease(){valid=false;return true}
  }),/Order revoked/);
  assert.deepEqual(writes,[]);
});

test('superseded, stale, previously consumed frames and duplicate ids are rejected',async()=>{
  const {run,writes,driver}=await fixture();
  await run(async({capture,dispatch})=>{
    const old=capture();
    const fresh=capture();
    await assert.rejects(dispatch(move(old.frame,'old')),/superseded/);
    driver.advance(201);
    old.captured_ms=driver.now();
    fresh.captured_ms=driver.now();
    await assert.rejects(dispatch(move(fresh.frame,'stale')),/Stale/);
    const current=capture();
    await dispatch(move(current.frame));
    await assert.rejects(dispatch(move(current.frame,'new')),/superseded/);
    await assert.rejects(dispatch(move(capture().frame)),/duplicate/);
  });
  assert.equal(writes.length,1);
});

test('missing observation at dispatch prevents a write, lost readback blocks retry',async()=>{
  for(const failAt of [2,3]){
    const {driver,run,writes,task}=await fixture();
    const read=driver.read;
    let reads=0;
    driver.read=()=>++reads===failAt?null:read();
    await assert.rejects(run(async({capture,dispatch})=>{
      const call=move(capture().frame);
      if(failAt===2)return dispatch(call);
      await assert.rejects(dispatch(call),/Missing robot observation/);
      capture();
    }),failAt===2?/Missing robot observation/:/Superseded/);
    assert.equal(writes.length,failAt-2);
    assert.equal(task.snapshot().steps[0].state,'unknown');
  }
});

test('pause bypasses the writer, invalidates in-flight motion and rejects stale release',async()=>{
  const {driver,run,writes,task,events}=await fixture();
  const entered=Promise.withResolvers(),resume=Promise.withResolvers();
  driver.apply=async(name,args,guard)=>{
    entered.resolve();
    await resume.promise;
    guard();
    writes.push({name,args});
  };
  const pending=run(({capture,dispatch})=>dispatch(move(capture().frame)));
  await entered.promise;
  await assert.rejects(run(assert.fail),/busy/);
  task.pause();
  assert(events.includes('hold'));
  resume.resolve();
  await assert.rejects(pending,/Superseded|paused/);
  await task.resume({generation:1,authorized:true,readback:()=> 'absent'});
  await assert.rejects(run(({capture,dispatch})=>dispatch(open(capture().frame))),/Superseded/);
  assert.deepEqual(writes,[]);
});

test('Pi receipt alone cannot confirm placement or justify replay after a lost receipt',async()=>{
  const {run,writes,task}=await fixture();
  await assert.rejects(run(({capture,dispatch})=>dispatch(open(capture().frame)),
    {allowRelease:()=>true,verify:()=>false}),/not verified/);
  const options={generation:1,authorized:true};
  await assert.rejects(task.resume({...options,readback:()=> 'unknown'}),/still unknown/);
  await task.resume({...options,readback:()=> 'confirmed'});
  assert.equal(task.snapshot().status,'complete');
  assert.equal(writes.length,1);
});

test('E4 driver clears motion and keeps a closed gripper on timeout',async()=>{
  const {e4Driver}=await import('../scripts/rua/e4.mjs');
  const commands=[];
  const game={t:0,closed:true,target:[0,0,.3],tick(){this.t+=.01},
    input:cmd=>commands.push(cmd),state:()=>({grip:[0,0,.3],open:.03,closed:true})};
  const driver=e4Driver(game);
  await assert.rejects(driver.apply('robot_move',move().args,()=>{}),/timed out/);
  assert.equal(commands.length,301);
  assert.deepEqual(commands.at(-1),{grip:true});
  assert(commands.every(cmd=>cmd.grip));
});

test('an executor cannot change the destination that authorizes release',async()=>{
  const {run,writes}=await fixture();
  await assert.rejects(run(null,{
    execute:(step,{capture,dispatch})=>{
      step.bin='C';
      return dispatch(open(capture().frame));
    },
    allowRelease:step=>step.bin==='C'
  }),/not authorized/);
  assert.equal(writes.length,0);
});

test('a driver fault after submission retires even an executor that catches the error',async()=>{
  const {driver,run,task}=await fixture();
  let attempts=0;
  driver.apply=async()=>{attempts++;throw Error('Lost receipt')};
  await assert.rejects(run(async({capture,dispatch})=>{
    await assert.rejects(dispatch(move(capture().frame)),/Lost receipt/);
    return dispatch(move(capture().frame,'retry'));
  }),/Superseded/);
  assert.equal(attempts,1);
  assert.equal(task.snapshot().steps[0].state,'unknown');
});

test('the E4 loader rejects changed assets before evaluating their contents',async t=>{
  const {loadE4}=await import('../scripts/rua/e4.mjs');
  const fs=require('node:fs/promises'),path=require('node:path');
  const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'flagdive-rua-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const folder=path.join(dir,'skydive-arena','robot');
  await fs.mkdir(folder,{recursive:true});
  await fs.writeFile(path.join(folder,'mujoco-bundle.js'),'throw Error("executed")');
  await assert.rejects(loadE4(dir),/Unexpected E4 asset/);
});
