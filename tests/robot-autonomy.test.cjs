'use strict';
const {before,test}=require('node:test');
const assert=require('node:assert/strict');
let createRobot,createPanelRobot,operate,limits;
before(async()=>{
  ({createRobot,createPanelRobot}=await import('../FlagDive/plugins/robot/index.mjs'));
  ({operate,limits}=await import('../scripts/rua/autonomy.mjs'));
});

function fixture(arm='native'){
  const applied=[],views=[],row={};
  const state={tip:[-150,20,300],closed:false,opening:30,captured_ms:0,
    items:'judge-only',held:'judge-only',score:'judge-only'};
  const driver={
    now:()=>state.captured_ms,read:()=>state,hold(){},
    async apply(name,args,guard){
      guard();
      applied.push({name,args});
      if(name==='robot_move')state.tip=[args.x,args.y,args.z];
      if(name==='press_space')state.closed=!state.closed;
      if(name==='robot_grip')state.closed=args.closed;
      state.captured_ms+=10;
    }
  };
  const tools=[{name:'press_space',description:'toggle',parameters:{
    type:'object',properties:{},required:[],additionalProperties:false}}];
  const robot=arm==='native'?createRobot({driver}):createPanelRobot({driver,tools});
  let time=0;
  const run=(choose,verify=()=>true)=>operate({arm,color:'blue',moving:false,robot,row,
    camera:async()=>Buffer.from('frame-'+state.captured_ms).toString('base64'),
    propose:async input=>{views.push(input);return {...choose(views.length),frames:2}},
    verify,now:()=>time,settle(){state.captured_ms+=500}});
  return {run,views,applied,row,state,late:()=>{time=limits.wall_ms}};
}
const move=(x,y,z)=>({name:'robot_move',args:{x,y,z}});
const grip=closed=>({name:'robot_grip',args:{closed}});
const space={name:'press_space',args:{}};

test('one fresh view per proposal, no inserted actions or feedback from the judge',async()=>{
  const f=fixture();
  const plan=[move(-123,-51,121),grip(true),move(-276,-350,92),grip(false)];
  await assert.rejects(f.run(i=>plan[i-1],()=>false),/Effect not verified/);
  assert.deepEqual(f.applied,plan);
  assert.equal(new Set(f.views.map(v=>v.jpeg)).size,4);
  assert.match(f.views[1].taskPrompt,/-123/);
  assert.doesNotMatch(JSON.stringify(f.views),/judge-only/);
  assert.equal(f.row.calls,4);
  assert.equal(f.row.commands,4);
});

test('release policy blocks either interface outside the destination',async()=>{
  for(const arm of ['gui','native']){
    const f=fixture(arm);
    await assert.rejects(f.run(i=>arm==='gui'?space:grip(i===1)),/Release not authorized/);
    assert.equal(f.state.closed,true);
    assert.equal(f.applied.length,1);
    assert.equal(f.row.steps[1].applied,undefined);
  }
});

test('Space can open over A only after independent host authorization',async()=>{
  const f=fixture('gui');
  f.state.tip=[-270,-360,80];
  f.state.closed=true;
  await f.run(()=>space);
  assert.deepEqual(f.applied,[space]);
  assert.equal(f.state.closed,false);
});

test('late, stale and cross-interface model decisions never reach the driver',async()=>{
  for(const [attempt,pattern] of [
    [f=>{f.late();return grip(true)},/Wall timeout/],
    [f=>{f.state.captured_ms+=201;return grip(true)},/Stale robot frame/],
    [()=>space,/Tool disabled/]
  ]){
    const f=fixture();
    await assert.rejects(f.run(()=>attempt(f)),pattern);
    assert.deepEqual(f.applied,[]);
  }
});

test('stops at the proposal ceiling without inserting a release',async()=>{
  const f=fixture();
  await assert.rejects(f.run(()=>grip(true)),/Decision limit/);
  assert.equal(f.applied.length,limits.decisions);
  assert.equal(f.state.closed,true);
});

test('browser pulses use only the declared input and exact tick budget',async()=>{
  const {primitiveDriver}=await import('../scripts/rua/primitive.mjs');
  let ticks=0,dragged=0,toggles=0;
  const keys=[],packets=[];
  const game={closed:true,input:p=>packets.push(p),tick:()=>ticks++};
  const panel={
    drag(x,y){assert.deepEqual([x,y],[0,-50]);return {drag:[0,-.05],v:[0,0,0],grip:1}},
    up(){dragged++},
    key(code,down){keys.push([code,down]);return {drag:null,v:[0,0,-1],grip:1}},
    toggle(){toggles++;throw Error('Lost packet')}
  };
  const driver=primitiveDriver(game,panel);
  await driver.apply('drag_to',{x:500,y:500,ticks:6},()=>{});
  assert.equal(dragged,1);
  assert.equal(ticks,6);
  assert.equal(packets.filter(p=>p.drag).length,2);
  await driver.apply('key_hold',{key:'S',ticks:31},()=>{});
  assert.equal(ticks,37);
  assert.deepEqual(keys,[['KeyS',true],['KeyS',false]]);
  await assert.rejects(driver.apply('press_space',{},()=>{}),/Lost packet/);
  assert.equal(toggles,1);
  assert.equal(ticks,37);
  assert.deepEqual(packets.at(-1),{grip:true});
});

test('joining independent blocks refuses missing, duplicated or mismatched inputs',async()=>{
  const {joinBlocks}=await import('../scripts/rua/autonomous-pairs.mjs');
  const meta={mode:'independent',policy:'autonomous',seed:42,ticks:1800,first:'gui',
    moving:false,color:'red',image:'frame'};
  const a={...meta,gui:{steps:[{image:'frame'}],ok:false}};
  const b={...meta,native:{steps:[{image:'frame'}],ok:true}};
  assert.deepEqual(joinBlocks([a,b]),[{...a,...b}]);
  assert.throws(()=>joinBlocks([a]),/Incomplete/);
  assert.throws(()=>joinBlocks([a,b,b]),/Duplicate/);
  assert.throws(()=>joinBlocks([a,{...b,image:'other'}]),/Mismatched/);
});

test('GUI driver rejects invalid durations, commands and packets before a physics tick',async()=>{
  const {primitiveDriver}=await import('../scripts/rua/primitive.mjs');
  let ticks=0,events=0;
  const game={closed:true,input(){},tick(){ticks++}};
  const driver=primitiveDriver(game,{
    key(){events++;return {v:[0,0,1],grip:false,drag:null}},
    toggle(){events++},
    drag(){events++}
  });
  for(const [name,args] of [
    ['key_hold',{key:'W',ticks:0}],['key_hold',{key:'X',ticks:10}],
    ['drag_to',{x:50,y:700,ticks:201}],['drag_to',{x:12.5,y:32,ticks:10}],
    ['press_space',{extra:true}],['robot_move',{}]
  ])await assert.rejects(driver.apply(name,args,()=>{}));
  assert.equal(events,0);
  await assert.rejects(driver.apply('key_hold',{key:'S',ticks:12},()=>{}),/packet/);
  assert.equal(events,2);
  assert.equal(ticks,0);
});

test('cancellation during asynchronous Space never reaches the game',async()=>{
  const {primitiveDriver}=await import('../scripts/rua/primitive.mjs');
  const messages=[];
  let cancelled=false;
  const game={closed:true,input:m=>messages.push(m),tick:()=>assert.fail('unexpected motion')};
  const driver=primitiveDriver(game,{async toggle(){
    cancelled=true;
    return {v:[0,0,0],drag:null,grip:0};
  }});
  await assert.rejects(driver.apply('press_space',{},()=>{if(cancelled)throw Error('cancelled')}),/cancelled/);
  assert.deepEqual(messages,[{grip:true}]);
});
