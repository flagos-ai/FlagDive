import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {wavPCM} from '../../FlagDive/solo/presentation.cjs';
import {openCamera,center} from './camera.mjs';
import {realClock} from './clock.mjs';
import {prepare} from './transfer.mjs';
import {visualAim} from './tracking.mjs';
import {locate} from './point.mjs';
import {listen} from './listen.mjs';
import {sortPair,cases} from './sorting.mjs';

export async function runPair({create,transport,python,dir,when,row,destinations=['A','A'],unconfirmed=false}){
  const game=await create({level:1,seed:17});
  let camera;
  try{
    prepare(game,2000,true,true);
    // Keep exactly two parcels on the moving belt for this custom task.
    game.cfg={...game.cfg,interval:60};
    const audio=async key=>{
      const pcm=wavPCM(await readFile(join(dir,key+'.wav')));
      if(pcm.length>32000*8)throw Error('Voice clip exceeds 8 seconds');
      return pcm;
    };
    const pcm=dir?await audio(cases[when]):Buffer.alloc(1280,42);
    const resume=dir&&when==='pause'?await audio('resume'):null;
    if(dir)camera=await openCamera(python,create.cameraInput(game));
    const capture=()=>camera.capture(game.data.qpos);
    const clock=dir?realClock(game):null;
    const aim=item=>{
      if(!dir)return async({capture})=>{
        // Privileged event control only.
        const [x,y]=game.position(item);
        return {frame:capture(),x:Math.round(x*1000)+51,y:Math.round(y*1000)};
      };
      const view={item};
      (row.picks??=[]).push(view);
      return visualAim({clock,camera:capture,predict:input=>locate(input,transport,200),
        color:item?'blue':'red',row:view,
        async center(jpeg,point){
          try{return await center(python,jpeg,point)}
          catch(e){
            // Only the initial localization can expand. A lost track must stop.
            if(view.views.length||e.message!=='No isolated parcel near point')throw e;
            view.wide=true;
            return center(python,jpeg,point,true);
          }
        }});
    };
    async function interpret(restart,start){
      if(!dir){
        for(let i=0;i<100;i++)game.tick();
        return {intent:restart?'resume':cases[when]};
      }
      const clip=restart?resume:pcm;
      const result=await clock.during(async()=>listen({jpeg:await capture(),pcm:clip,start},transport));
      return {...result,pcm_sha256:createHash('sha256').update(clip).digest('hex')};
    }
    await sortPair({game,clock,when,pcm,interpret,aim,row,destinations,unconfirmed});
    row.ok=true;
    return {
      colors:game.items.slice(0,2).map(i=>i.color),
      lifts:[...game.lifts],
      releases:game.events.filter(e=>e.type==='release').map(e=>e.item),
      bins:game.settled.slice(0,2),
      held:game.held,
      intent:row.decisions[0].intent,
      settled:game.events
        .filter(e=>e.type==='settle'&&(e.item===0||e.item===1)&&['A','B','C'].includes(e.where))
        .sort((a,b)=>a.item-b.item)
        .map(e=>e.where)
    };
  }catch(e){
    row.ok=false;
    row.error=e.message.slice(0,180);
    row.bins=game.settled.slice(0,2);
    const releases=game.events.filter(e=>e.type==='release').map(e=>e.item);
    row.duplicates=releases.length-new Set(releases).size;
    row.releases=releases;
    throw e;
  }finally{camera?.close();game.dispose()}
}
