'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');

async function pilot({bin='C',wrongBin=false,miss=false}={}){
  const {operate}=await import('../scripts/rua/autonomy.mjs');
  const {createSkills}=await import('../scripts/rua/skills.mjs');
  const {PickTargetError}=await import('../scripts/rua/camera.mjs');
  const {createRobot}=await import('../FlagDive/plugins/robot/index.mjs');
  const state={tip:[0,0,240],opening:100,closed:false,captured_ms:0};
  const requests=[],commands=[],points=[],row={};
  const driver={
    now:()=>state.captured_ms,read:()=>state,hold(){},
    async apply(name,args,guard){
      guard();
      commands.push({name,args});
      if(name==='robot_move')state.tip=[args.x,args.y,args.z];
      else state.closed=args.closed;
      state.captured_ms+=10;
    }
  };
  const skills=createSkills({moving:false,now:driver.now,tick(){state.captured_ms+=10},
    async refine(jpeg,point,wide){
      points.push({jpeg,point,wide});
      if(!wide)throw new PickTargetError('No isolated parcel near point');
      return point;
    }});
  const plan=[
    {name:'pick',args:{x:110,y:100}},
    {name:'pick',args:{x:540,y:400}},
    {name:'place',args:{bin:wrongBin?'B':bin}}
  ];
  const run=()=>operate({arm:'skill',planner:true,bin,skills,color:'blue',moving:false,
    robot:createRobot({driver}),row,verify:()=>!miss,settle(){},
    camera:async()=>Buffer.from('image'+requests.length).toString('base64'),
    beltView:async jpeg=>Buffer.from('crop-'+jpeg).toString('base64'),
    propose:async request=>{
      requests.push(request);
      return plan[requests.length-1];
    }});
  return {run,requests,commands,points,row};
}

test('a rejected pick uses a new camera, maps crop coordinates once and releases only at C',async()=>{
  const {run,requests,commands,points,row}=await pilot();
  await run();
  assert.equal(requests.length,3);
  assert.match(requests[1].taskPrompt,/No isolated parcel/);
  assert.deepEqual(requests.map(r=>Buffer.from(r.jpeg,'base64').toString()),
    ['image0','crop-'+Buffer.from('image1').toString('base64'),'image2']);
  assert.deepEqual(points[1],{jpeg:Buffer.from('image1').toString('base64'),point:{x:540,y:463},wide:true});
  assert.deepEqual(row.steps[1].beltPoint,{x:540,y:400});
  assert.deepEqual(row.steps[0].motion,[]);
  assert.ok(row.steps[0].frame<row.steps[1].frame);
  assert.equal(commands.length,7);
  assert.deepEqual(commands[5].args,{x:270,y:-360,z:80});
  assert.deepEqual(commands[6].args,{closed:false});
});

test('neither an unauthorized destination nor a failed judge can cause automatic replay',async()=>{
  const wrong=await pilot({wrongBin:true});
  await assert.rejects(wrong.run(),/Bin not authorized/);
  assert.equal(wrong.commands.length,4);
  const miss=await pilot({miss:true});
  await assert.rejects(miss.run(),/Effect not verified/);
  assert.equal(miss.requests.length,3);
  assert.equal(miss.commands.length,7);
});
