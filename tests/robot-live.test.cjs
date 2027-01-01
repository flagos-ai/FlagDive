'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {TaskState}=require('../FlagDive/solo/task-state.cjs');

test('the passive clock advances in whole ticks and refuses large scheduling gaps',async()=>{
  const {realClock}=await import('../scripts/rua/clock.mjs');
  const game={t:3,tick(){this.t+=.01}};
  let t=100;
  const clock=realClock(game,()=>t);
  await clock.during(async()=>{t+=137});
  assert.equal(clock.elapsed(),130);
  assert.equal(clock.lag(),7);
  await assert.rejects(clock.during(async()=>{t+=210}),/fell behind/);
  assert.equal(clock.elapsed(),130);
});

async function trial({latencies=[1000,100,100],points=[500,523,538],pauseAt}={}){
  const {visualAim}=await import('../scripts/rua/tracking.mjs');
  const {createRobot}=await import('../FlagDive/plugins/robot/index.mjs');
  const task=new TaskState({plan:[{kind:'transfer'}]});
  const writes=[],inputs=[],anchors=[],row={};
  let time=0,index=0;
  const now=()=>time;
  const driver={now,hold(){},
    read:()=>({tip:[0,0,240],opening:50,closed:false,captured_ms:time}),
    async apply(name,args){writes.push(args);time+=500}
  };
  const robot=createRobot({driver});
  const aim=visualAim({color:'red',row,
    clock:{async during(fn){
      const value=await fn();
      if(pauseAt===index)task.pause();
      time+=latencies[index++];
      return value;
    }},
    camera:async()=>'jpeg-'+index,
    predict:async input=>{inputs.push(input);return {point:{x:487,y:480},frames:2}},
    center:async(jpeg,anchor)=>{
      anchors.push(anchor);
      assert.equal(jpeg,'jpeg-'+index);
      if(points[index]===null)throw Error('Lost parcel');
      return {x:points[index],y:500};
    }});
  const promise=robot.run({task,index:0,generation:task.generation,model:'test',
    execute:async(step,{capture,dispatch})=>{
      const move=(x,y,z,frame)=>dispatch({id:'move-'+frame.frame,frame:frame.frame,
        name:'robot_move',args:{x,y,z}});
      const target=await aim({capture,move,now});
      return move(target.x,target.y,240,target.frame);
    },verify:()=>true});
  return {promise,row,writes,inputs,anchors};
}

test('one model choice and two fresh images drive staging and final intercept',async()=>{
  const {promise,row,writes,inputs,anchors}=await trial();
  await promise;
  assert.deepEqual(inputs,[{color:'red',jpeg:'jpeg-0'}]);
  assert.deepEqual(row.views.map(v=>v.age),[1000,100,100]);
  assert.deepEqual(anchors,[{x:487,y:480},{x:523,y:500},{x:537,y:500}]);
  assert.deepEqual(writes,[{x:32,y:20,z:240},{x:103,y:-50,z:240}]);
});

test('a stale refresh never authorizes motion even after a successful model call',async()=>{
  for(const [latencies,allowed] of [[[1000,210,100],0],[[1000,100,210],1]]){
    const {promise,writes}=await trial({latencies});
    await assert.rejects(promise,/Stale robot frame/);
    assert.equal(writes.length,allowed);
  }
});

test('expired, missing, displaced and cancelled observations have no fallback',async()=>{
  for(const [options,reason,allowed] of [
    [{latencies:[3010]},/Track expired/,0],
    [{points:[500,700]},/discontinuity/,0],
    [{points:[500,523,null]},/Lost parcel/,1],
    [{pauseAt:1},/Superseded|Inactive/,0],
    [{pauseAt:2},/Superseded|Inactive/,1]
  ]){
    const {promise,writes}=await trial(options);
    await assert.rejects(promise,reason);
    assert.equal(writes.length,allowed);
  }
});
