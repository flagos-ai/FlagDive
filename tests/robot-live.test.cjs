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

async function trial({latencies=[1000,100,100],points=[500,523,538],pauseAt,rate}={}){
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
  const aim=visualAim({rate,color:'red',row,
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

test('single-view compensation includes staging time and approach at each belt rate',async()=>{
  const {singleView}=await import('../scripts/rua/innata-aim.mjs');
  for(const arm of ['C','D']){
    for(const speed of [30,60,90]){
      const row={arm,raw:{x:500,y:500}};
      let t=1000;
      const capture=()=>({captured_ms:t});
      const target=await singleView({capture,now:()=>t,async move(x,y,z,frame){
        assert.deepEqual([x,y,z,frame],[arm==='C'?speed:0,20,240,capture()]);
        t+=500;
      }},{captured_ms:0},row,speed/1000);
      assert.equal(row.age_ms,1500);
      assert.deepEqual(target,{frame:capture(),x:arm==='C'?Math.round(speed*3.2):0,y:-50});
    }
  }
});

test('a fresh robot frame cannot extend a target past three seconds',async()=>{
  const {singleView}=await import('../scripts/rua/innata-aim.mjs');
  for(const arm of ['C','D']){
    let t=2800;
    const row={arm,raw:{x:500,y:500}};
    await assert.rejects(singleView({now:()=>t,capture:()=>({captured_ms:t}),
      async move(){t+=300}},{captured_ms:0},row,.03),/Track expired/);
  }
});

test('90 mm/s refresh changes both crop prediction and final approach lead',async()=>{
  const {promise,writes,anchors}=await trial({rate:.09,points:[500,570,613]});
  await promise;
  assert.equal(anchors[1].x,570);
  assert.equal(writes[1].x,145+9+153);
});
