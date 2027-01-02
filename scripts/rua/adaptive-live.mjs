// Paired real-time E4 worlds. Record observation windows for clocked replay.
import {parseArgs} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';
import {loadE4} from './e4.mjs';
import {center,openCamera} from './camera.mjs';
import {realClock} from './clock.mjs';
import {prepare,runPick} from './transfer.mjs';
import {locate,localService} from './point.mjs';
import {innata,digest} from './innata-client.mjs';
import {adaptiveAim,programBelt,scenarios} from './adaptive.mjs';
import {singleView} from './innata-aim.mjs';
import {visualAim} from './tracking.mjs';

const {values:{adapter,root,python,port}}=parseArgs({options:{
  adapter:{type:'string'},root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'},port:{type:'string',default:'51281'}
}});
if(!adapter||!/^\d{1,5}$/.test(port)||+port<1||+port>65535)throw Error('Expected --adapter and valid port');
const create=await loadE4(root);
const service=localService(+port);
async function idle(){
  const deadline=performance.now()+120000;
  while(performance.now()<deadline){
    const health=await fetch('http://127.0.0.1:'+port+'/health',{redirect:'error',signal:AbortSignal.timeout(3000)});
    if(health.ok&&(await health.json()).pending_completions===0)return;
    await sleep(500);
  }
  throw Error('Service busy before capture');
}

async function run(scenario){
  const {seed,ticks,color,changes,delay,experiment}=scenario;
  const worlds=[];
  try{
    for(const arm of 'ABCDE'){
      const game=await create({level:1,seed});
      const world={arm,game};
      worlds.push(world);
      prepare(game,ticks,true,true);
      programBelt(game,changes);
      if(arm!=='C')world.camera=await openCamera(python,create.cameraInput(game));
    }
    await idle();
    let first,shared;
    const rows=await Promise.all(worlds.map(async({arm,game,camera})=>{
      const row={seed,color,experiment,arm,success:false,windows:[],crops:[]};
      const timer=realClock(game);
      const clock={...timer,async during(fn){
        const window=[];
        row.windows.push(window);
        try{
          return await timer.during(()=>{
            window.push(timer.elapsed());
            return fn();
          });
        }finally{window.push(timer.elapsed())}
      }};
      const started=performance.now();
      async function aim(control){
        const frame=control.capture();
        const initial=await clock.during(async()=>{
          first??=worlds[0].camera.capture(worlds[0].game.data.qpos);
          const jpeg=await first;
          row.image=digest(jpeg);
          const input={jpeg,color};
          const prediction=await (arm==='A'?locate(input,service,200):(shared??=innata(adapter,input)));
          row.raw=prediction.point;
          row.request_ms=prediction.request_ms;
          row.received_ms=timer.elapsed();
          if(delay)await sleep(delay);
          return {frame,jpeg,prediction};
        });
        row.first_ms=timer.elapsed();
        if(arm==='C')return singleView(control,frame,row,.03);
        const sensors={row,clock,initial,camera:()=>camera.capture(game.data.qpos),
          center:async(jpeg,anchor)=>{
            const crop={anchor};
            row.crops.push(crop);
            crop.point=await center(python,jpeg,anchor);
            return crop.point;
          }};
        if(arm==='A'||arm==='B')return visualAim(sensors)(control);
        return adaptiveAim(sensors,control);
      }
      try{
        await runPick({game,color,row,clock,aim});
        row.success=true;
      }catch(error){row.error=error.message.slice(0,140)}
      row.wall_ms=Math.round(performance.now()-started);
      row.lag_ms=Math.round(timer.lag());
      return row;
    }));
    for(const row of rows)console.log(JSON.stringify(row));
  }finally{
    for(const {camera,game} of worlds){camera?.close();game.dispose()}
  }
}
for(const scenario of scenarios())await run(scenario);
