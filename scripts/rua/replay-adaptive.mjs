// Re-run the E4 controller and independent judge, advancing physics by the
// recorded observation windows. --render rechecks RGB crops and initial hashes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {adaptiveAim,programBelt,scenarios} from './adaptive.mjs';
import {report} from './adaptive-report.mjs';
import {loadE4} from './e4.mjs';
import {prepare,runPick} from './transfer.mjs';
import {singleView} from './innata-aim.mjs';
import {visualAim} from './tracking.mjs';
import {center,openCamera} from './camera.mjs';
import {digest} from './innata-client.mjs';

const {values:{file,root,python,render}}=parseArgs({options:{
  file:{type:'string',default:'docs/rua-adaptive.jsonl'},
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  render:{type:'boolean'},python:{type:'string',default:'python3'}
}});
const create=await loadE4(root);
const records=(await readFile(file,'utf8')).trim().split('\n').map(line=>JSON.parse(line));

const summary=report(records);

async function replay(sample,scenario,camera){
  const {seed,color,arm,raw,windows,crops}=sample;
  // No model decision means there is no trajectory to reproduce.
  if(!raw){
    assert.equal(windows.length,1);
    for(const key of ['picked','lift','retained','settled','views'])assert.equal(sample[key],undefined);
    return;
  }
  const game=await create({level:1,seed});
  try{
    prepare(game,scenario.ticks,true,true);
    programBelt(game,scenario.changes);
    const start=Math.round(game.t*1000);
    const elapsed=()=>Math.round(game.t*1000)-start;
    function advanceTo(ms){
      assert(Number.isInteger(ms)&&ms%10===0&&ms>=elapsed()&&ms<=30000);
      while(elapsed()<ms)game.tick();
    }
    let wi=0,ci=0;
    const clock={async during(fn){
      const [begin,end]=windows[wi++];
      advanceTo(begin);
      try{return await fn()}finally{advanceTo(end)}
    }};
    const row={arm,raw,success:false};
    const observe=async()=>camera?camera.capture(game.data.qpos):'';
    async function aim(control){
      const frame=control.capture();
      const jpeg=await clock.during(observe);
      if(camera)assert.equal(digest(jpeg),sample.image);
      assert.equal(elapsed(),sample.first_ms);
      if(arm==='C')return singleView(control,frame,row,.03);
      const sensors={row,clock,camera:observe,initial:{frame,jpeg,prediction:{point:raw,frames:sample.frames}},
        async center(image,anchor){
          const crop=crops[ci++];
          assert.deepEqual(anchor,crop.anchor);
          if(camera){
            const point=await center(python,image,anchor);
            assert.deepEqual(point,crop.point);
          }
          if(!crop.point)throw Error('No isolated parcel near point');
          return crop.point;
        }};
      if(arm==='A'||arm==='B')return visualAim(sensors)(control);
      return adaptiveAim(sensors,control);
    }
    try{
      await runPick({game,color,row,aim});
      row.success=true;
    }catch(error){
      if(error.code==='ERR_ASSERTION')throw error;
      row.error=error.message;
    }
    assert.equal(wi,windows.length);
    assert.equal(ci,crops.length);
    for(const key of ['success','error','views','age_ms','stage_mm_s','final_mm_s','picked','lift','retained','settled'])
      assert.deepEqual(row[key],sample[key],seed+' '+color+' '+arm+' '+key);
  }finally{game.dispose()}
}

let index=0;
for(const scenario of scenarios()){
  const {seed}=scenario;
  let camera;
  try{
    if(render){
      const game=await create({level:1,seed});
      try{camera=await openCamera(python,create.cameraInput(game))}finally{game.dispose()}
    }
    for(const sample of records.slice(index,index+5))await replay(sample,scenario,camera);
    index+=5;
  }finally{camera?.close()}
}
assert.equal(index,records.length);
console.log(JSON.stringify(summary,null,2));
