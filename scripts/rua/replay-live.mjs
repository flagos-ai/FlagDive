// Re-render the later views and repeat the physics at recorded tick times.
// No server, saved screenshots or wall-clock sleeps are needed.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {loadE4} from './e4.mjs';
import {center,openCamera} from './camera.mjs';
import {prepare,runPick} from './transfer.mjs';
import {compare,visualAim} from './tracking.mjs';

const {values}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'},stress:{type:'boolean'}
}});
const create=await loadE4(values.root);
const records=JSON.parse(await readFile(new URL('../../docs/rua-live.json',import.meta.url),'utf8'));
assert.equal(records.length,16);
let matched=0;
for(const sample of records){
  const {seed,ticks,color,views}=sample;
  const game=await create({level:1,seed});
  const row={seed,ticks,color,clearView:sample.clearView};
  let camera;
  try{
    prepare(game,ticks,true,sample.clearView);
    camera=await openCamera(values.python,create.cameraInput(game));
    const start=Math.round(game.t*1000);
    const elapsed=()=>Math.round(game.t*1000)-start;
    let index=0;
    const clock={
      async beforeTick(){},
      async during(fn){
        if(values.stress){
          const result=await fn();
          // Impose two seconds for the model view, 100 ms per refresh.
          const age=index++===0?2000:100;
          for(let ms=0;ms<age;ms+=10)game.tick();
          return result;
        }
        const view=views[index++];
        if(view){
          while(elapsed()<view.time)game.tick();
          assert.equal(elapsed(),view.time);
        }
        const result=await fn();
        assert(view,'Unexpected extra camera view');
        for(let ms=0;ms<view.age;ms+=10)game.tick();
        return result;
      }
    };
    const aim=visualAim({clock,color,row,camera:()=>camera.capture(game.data.qpos),
      predict:async()=>({point:sample.raw,frames:sample.frames}),
      center:(jpeg,point)=>center(values.python,jpeg,point)});
    const trial=runPick({game,color,row,clock,aim});
    if(values.stress){
      try{
        await trial;
        row.outcome='delivered';
      }catch(e){
        row.outcome=e.message;
      }
      if(row.views.length===3){
        for(const mode of ['direct','predict','refresh'])row[mode]=await compare(create,row,mode);
      }
      console.log(JSON.stringify(row));
      continue;
    }
    if(sample.error)await assert.rejects(trial,{message:sample.error});
    else if(!sample.live)await assert.rejects(trial,/Effect not verified/);
    else await trial;
    if(row.image===sample.image)matched++;
    assert.deepEqual(row.views,views);
    if(sample.error)continue;
    assert.equal(elapsed(),sample.sim_ms);
    for(const key of ['picked','lift','retained','settled'])assert.equal(row[key],sample[key]);
    for(const mode of ['direct','predict','refresh'])assert.equal(await compare(create,row,mode),sample[mode]);
  }finally{camera?.close();game.dispose()}
}
if(!values.stress)console.log(JSON.stringify({replayed:records.length,identical_initial_jpegs:matched}));
