'use strict';
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
const {TaskState}=require('../FlagDive/solo/task-state.cjs');
let pixel,guiDriver,createRobot;
before(async()=>{
  ({pixel,guiDriver}=await import('../scripts/rua/panel.mjs'));
  ({createRobot}=await import('../FlagDive/plugins/robot/index.mjs'));
});

test('top-view calibration uses integer screen pixels within half a pixel of target',()=>{
  assert.deepEqual(pixel(80,-50),[860,300]);
  assert.deepEqual(pixel(-270,-360),[799,354]);
  for(const x of [-600,-301,0,600])for(const y of [-500,-50,120]){
    const [u,v]=pixel(x,y);
    assert.ok(Math.abs((u-860)/.175+80-x)<=2.86);
    assert.ok(Math.abs((300-v)/.175-50-y)<=2.86);
  }
  assert.throws(()=>pixel(880,0),/Outside/);
  assert.throws(()=>pixel(0,NaN),/Outside/);
});

function fixture(){
  const inputs=[],actions=[];
  let z=300;
  const game={
    closed:true,t:0,
    input(msg){inputs.push(msg)},
    state:()=>({grip:[0,0,z/1000],open:.02,closed:game.closed}),
    tick(){
      const msg=inputs.at(-1);
      z+=msg.v[2]*2.2;
      game.closed=Boolean(msg.grip);
      game.t+=.01;
    }
  };
  const packet=(vz=0)=>({v:[0,0,vz],drag:[0,0],grip:1});
  const panel={
    async drag(){actions.push('drag');return packet()},
    async key(code,down){
      actions.push([code,down]);
      return packet(down?(code==='KeyW'?1:-1):0);
    },
    async up(){actions.push('up')},
    async toggle(){actions.push('toggle');return {...packet(),grip:0,drag:null}}
  };
  return {panel,inputs,actions,game,driver:guiDriver(game,panel)};
}

test('GUI moves use W/S, preserve closure and clear held inputs',async()=>{
  const {driver,game,actions,inputs}=fixture();
  for(const z of [122,240]){
    await driver.apply('robot_move',{x:0,y:0,z},()=>{});
    assert.ok(Math.abs(driver.read().tip[2]-z)<4);
    assert.deepEqual(inputs.at(-1),{grip:true});
  }
  assert.equal(game.closed,true);
  assert.deepEqual(actions,['drag',['KeyS',true],['KeyS',false],'up',
    'drag',['KeyW',true],['KeyW',false],'up']);
});

test('cancelling during an awaited Space event cannot release the held item',async()=>{
  const {panel,driver,game,inputs}=fixture();
  const task=new TaskState({plan:[{kind:'deposit',bin:'A'}]});
  const robot=createRobot({driver});
  let sent=false;
  panel.toggle=async()=>{
    sent=true;
    task.pause();
    return {grip:0,v:[0,0,0]};
  };
  await assert.rejects(robot.run({task,generation:0,index:0,model:'test',
    execute:(_,api)=>api.dispatch({name:'robot_grip',args:{closed:false},
      frame:api.capture().frame,id:'open'}),
    allowRelease:()=>true,verify:()=>true}));
  assert.equal(sent,true);
  assert.equal(game.t,0);
  assert.equal(game.closed,true);
  assert.ok(inputs.every(p=>p.grip===true));
});

test('a missing drag receipt stops without motion or a second attempt',async()=>{
  const {driver,panel,inputs,game}=fixture();
  let count=0;
  panel.drag=async()=>{count++;throw Error('Missing GUI input')};
  await assert.rejects(driver.apply('robot_move',{x:0,y:0,z:240},()=>{}),/Missing GUI/);
  assert.equal(count,1);
  assert.equal(game.t,0);
  assert.deepEqual(inputs,[{grip:true}]);
});

test('stale camera frames stop before either browser or simulation input',async()=>{
  const {driver,actions,game,inputs}=fixture();
  const task=new TaskState({plan:[{kind:'transfer',bin:'A'}]});
  const robot=createRobot({driver});
  await assert.rejects(robot.run({task,generation:0,index:0,model:'test',
    execute:(_,api)=>{
      const {frame}=api.capture();
      game.t=.21;
      return api.dispatch({name:'robot_move',args:{x:0,y:0,z:240},frame,id:'move'});
    },verify:()=>true}),/Stale robot frame/);
  assert.deepEqual(actions,[]);
  assert.deepEqual(inputs,[]);
});

test('recorded pairs retain the same initial images and raw proposals across replays',()=>{
  const first=require('../docs/rua-matched.json');
  const raw=require('../docs/rua-matched-raw.json');
  const key=r=>[r.seed,r.ticks,r.color,r.moving].join('/');
  const index=new Map(raw.map(r=>[key(r),r]));
  assert.equal(index.size,12);
  assert.equal(first.length,24);
  for(const pair of first){
    const replay=index.get(key(pair));
    assert.equal(pair.image,replay.image);
    if(pair.mode==='shared'){
      assert.deepEqual(pair.gui.point,pair.native.point);
      assert.deepEqual(pair.gui.refined,pair.native.refined);
      for(const arm of ['gui','native']){
        assert.equal(replay[arm].calls,0);
        assert.deepEqual(replay[arm].point,pair[arm].point);
      }
    }
    for(const attempt of [pair.gui,pair.native,replay.gui,replay.native]){
      assert.equal(attempt.false_completion,false);
      if(attempt.ok){
        assert.equal(attempt.picked,pair.color);
        assert.equal(attempt.lift,true);
        assert.equal(attempt.retained,true);
        assert.equal(attempt.settled,'A');
        assert.equal(attempt.releases,1);
        assert.equal(attempt.wrong_release,false);
      }
    }
  }
});
