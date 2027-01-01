// Four independent, real-time E4 simulations per initial image. No hardware driver.
import {readFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
import {singleView} from './innata-aim.mjs';
import {loadE4} from './e4.mjs';
import {openCamera,center,project} from './camera.mjs';
import {realClock} from './clock.mjs';
import {prepare,runPick} from './transfer.mjs';
import {localService,locate} from './point.mjs';
import {visualAim} from './tracking.mjs';

const {values:{root,python,port,adapter,recover}}=parseArgs({options:{
  root:{type:'string',default:'experiments/runs/goal1/MiniSkydive'},
  python:{type:'string',default:'python3'},port:{type:'string',default:'51281'},
  adapter:{type:'string'},recover:{type:'string'}
}});
if((!adapter&&!recover)||!/^\d{1,5}$/.test(port)||+port<1||+port>65535)throw Error('Expected --adapter executable and valid port');
const create=await loadE4(root);
const transport=localService(+port);
const digest=jpeg=>createHash('sha256').update(jpeg,'base64').digest('hex');
async function innata({jpeg,color}){
  const output=await new Promise((resolve,reject)=>{
    const child=execFile(adapter,[],{timeout:15000,maxBuffer:8192},(error,text)=>error?reject(error):resolve(text));
    child.stdin.on('error',reject);
    child.stdin.end(JSON.stringify({jpeg,color}));
  });
  const reply=JSON.parse(output);
  if(reply.sha!==digest(jpeg)||reply.color!==color)throw Error('Mismatched prediction');
  if(!reply.point)throw Error('No camera point');
  project(reply.point);
  return {point:reply.point,frames:1,request_ms:reply.request_ms};
}

async function batch(seed,ticks,color,speed){
  const rate=speed/1000;
  const worlds=[];
  try{
    for(const arm of (recover?'A':'ABCD')){
      const game=await create({level:1,seed});
      worlds.push({arm,game});
      prepare(game,ticks,true,true);
      game.cfg={...game.cfg,speed:rate};
    }
    // Warm camera processes before starting any clock. Only A and B refresh.
    for(const w of worlds.slice(0,2))w.camera=await openCamera(python,create.cameraInput(w.game));
    let first,shared;
    const rows=await Promise.all(worlds.map(async({arm,game,camera})=>{
      const row={seed,ticks,color,speed,arm,success:false};
      const clock=realClock(game);
      const started=performance.now();
      const aim=async control=>{
        const {capture,now}=control;
        const frame=capture();
        const {jpeg,prediction}=await clock.during(async()=>{
          first??=worlds[0].camera.capture(worlds[0].game.data.qpos);
          const jpeg=await first;
          row.image=digest(jpeg);
          const input={jpeg,color};
          const prediction=await (arm==='A'?locate(input,transport,200):(shared??=innata(input)));
          return {jpeg,prediction};
        });
        row.raw=prediction.point;
        row.request_ms=prediction.request_ms;
        row.first_ms=now()-frame.captured_ms;
        if(camera){
          return visualAim({clock,color,row,rate,initial:{frame,jpeg,prediction},
            camera:()=>camera.capture(game.data.qpos),center:(jpg,p)=>center(python,jpg,p)})(control);
        }
        return singleView(control,frame,row,rate);
      };
      try{
        await runPick({game,color,row,clock,aim});
        row.success=true;
      }catch(error){
        row.error=error.message.slice(0,140);
      }
      row.wall_ms=Math.round(performance.now()-started);
      row.lag_ms=Math.round(clock.lag());
      return row;
    }));
    for(const row of rows)console.log(JSON.stringify(row));
  }finally{
    for(const {game,camera} of worlds){camera?.close();game.dispose()}
  }
}
if(recover){
  // Only connections refused before the first inference. Keep this log separate.
  const records=(await readFile(recover,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
  for(const row of records){
    if(row.arm!=='A'||row.error!=='Unexpected server response: 503'||row.raw)continue;
    const deadline=performance.now()+120000;
    while(true){
      const health=await fetch('http://127.0.0.1:'+port+'/health',
        {redirect:'error',signal:AbortSignal.timeout(3000)});
      if(health.ok&&(await health.json()).pending_completions===0)break;
      if(performance.now()>deadline)throw Error('Service still busy');
      await sleep(1000);
    }
    await batch(row.seed,row.ticks,row.color,row.speed);
  }
}else{
  for(const [seed,ticks] of [[101,1800],[105,1950],[110,2100]])
    for(const color of ['blue','red'])
      for(const speed of [30,60,90])await batch(seed,ticks,color,speed);
}
