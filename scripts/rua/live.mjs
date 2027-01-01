import {setTimeout as sleep} from 'node:timers/promises';
import {parseArgs} from 'node:util';
import {loadE4} from './e4.mjs';
import {openCamera,center} from './camera.mjs';
import {realClock} from './clock.mjs';
import {mixedScenes,prepare,runPick} from './transfer.mjs';
import {localService,locate} from './point.mjs';
import {compare,visualAim} from './tracking.mjs';

const {values}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'},port:{type:'string',default:'51278'},
  holdout:{type:'boolean'},wait:{type:'boolean'},short:{type:'boolean'},'clear-view':{type:'boolean'}
}});
if(!/^\d{1,5}$/.test(values.port)||+values.port<1||+values.port>65535)throw Error('Invalid port');
const transport=localService(+values.port);
const unitMs=values.short?200:1000;
const create=await loadE4(values.root);
async function waitForIdle(){
  const deadline=performance.now()+120000;
  while(performance.now()<deadline){
    const health=await fetch('http://127.0.0.1:'+values.port+'/health',
      {redirect:'error',signal:AbortSignal.timeout(3000)});
    if(!health.ok)throw Error('Health check failed');
    if((await health.json()).pending_completions===0)return;
    await sleep(2000);
  }
  throw Error('Service busy before capture');
}
const scenes=values.holdout?mixedScenes:[[17,2000]];
for(const [seed,ticks] of scenes){
  for(const color of values.holdout?['blue','red']:['blue']){
    const game=await create({level:1,seed});
    const row={seed,ticks,color,unitMs,clearView:!!values['clear-view']};
    let camera;
    try{
      if(values.wait)await waitForIdle();
      prepare(game,ticks,true,row.clearView);
      camera=await openCamera(values.python,create.cameraInput(game));
      const clock=realClock(game);
      const aim=visualAim({clock,color,row,camera:()=>camera.capture(game.data.qpos),
        predict:input=>locate(input,transport,unitMs),center:(jpeg,point)=>center(values.python,jpeg,point)});
      try{
        await runPick({game,color,row,clock,aim});
        row.live=true;
      }catch(e){
        if(e.message!=='Effect not verified')throw e;
        row.live=false;
        process.exitCode=1;
      }
      row.sim_ms=clock.elapsed();
      row.lag_ms=Math.round(clock.lag());
      for(const mode of ['direct','predict','refresh'])row[mode]=await compare(create,row,mode);
      if((row.refresh==='delivered')!==row.live)throw Error('Live replay mismatch');
    }catch(e){
      row.error=e.message.slice(0,180);
      process.exitCode=1;
    }finally{camera?.close();game.dispose()}
    console.log(JSON.stringify(row));
  }
}
