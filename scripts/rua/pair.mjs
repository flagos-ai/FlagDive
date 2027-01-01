import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {wavPCM} from '../../FlagDive/solo/presentation.cjs';
import {openCamera,center} from './camera.mjs';
import {realClock} from './clock.mjs';
import {prepare} from './transfer.mjs';
import {visualAim} from './tracking.mjs';
import {locate,proposeAction} from './point.mjs';
import {instruction} from './autonomy.mjs';
import {listen} from './listen.mjs';
import {sortPair,cases} from './sorting.mjs';

export async function runPair({create,transport,python,dir,when,row,destinations=['A','A'],unconfirmed=false,
  skills=false,seed=17,ticks=2000,sequence}){
  const game=await create({level:1,seed});
  let camera;
  try{
    prepare(game,ticks,true,true);
    if(sequence){
      row.shapes=game.items.slice(0,2).map(i=>i.shape);
      if(game.items[0].color!=='red'||game.items[1].color!=='blue')throw Error('Unexpected parcel order');
    }
    // Keep exactly two parcels on the moving belt for this custom task.
    game.cfg={...game.cfg,interval:60};
    const audio=async key=>{
      const pcm=wavPCM(await readFile(join(dir,key+'.wav')));
      if(pcm.length>32000*8)throw Error('Voice clip exceeds 8 seconds');
      return pcm;
    };
    const clips=await Promise.all((sequence??[cases[when]]).map(key=>dir?audio(key):Buffer.alloc(1280,42)));
    const expected=sequence?.map(key=>key.at(-1));
    const resume=dir&&when==='pause'?await audio('resume'):null;
    if(dir)camera=await openCamera(python,create.cameraInput(game));
    const capture=()=>camera.capture(game.data.qpos);
    const clock=dir?realClock(game):null;
    const aim=(item,initial)=>{
      if(!dir)return async({capture})=>{
        // Privileged event control only.
        const [x,y]=game.position(item);
        return {frame:capture(),x:Math.round(x*1000)+51,y:Math.round(y*1000)};
      };
      const view={item};
      (row.picks??=[]).push(view);
      return visualAim({clock,camera:capture,initial,predict:input=>locate(input,transport,200),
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
    async function proposeSkill({step,frame,tools}){
      if(!dir){
        if(step.kind==='deposit')return {name:'place',args:{bin:step.bin}};
        const [x,y]=game.position(step.item);
        return {name:'pick',args:{x:Math.round(500+x*1000/1.28),y:Math.round(500-(y*1000+50)/.64)}};
      }
      const color=step.item?'blue':'red';
      const depositing=step.kind==='deposit';
      const taskPrompt=depositing?
        'Current order: deposit the '+color+' parcel in bin '+step.bin+'. Gripper commanded closed. '+
        'Call place once with the destination from the order. Do not narrate.':
        instruction('skill',color,true,frame,[]);
      const available=depositing?tools.filter(t=>t.name==='place'):tools;
      return clock.during(async()=>{
        const jpeg=await capture();
        const action=await proposeAction({arm:'skill',jpeg,tools:available,taskPrompt},transport);
        return {...action,jpeg};
      });
    }
    async function interpret(restart,start,index=0){
      if(!dir){
        for(let i=0;i<100;i++)game.tick();
        return {intent:restart?'resume':expected?.[index]??cases[when]};
      }
      const clip=restart?resume:clips[index];
      const result=await clock.during(async()=>listen({jpeg:await capture(),pcm:clip,start},transport));
      return {...result,pcm_sha256:createHash('sha256').update(clip).digest('hex')};
    }
    await sortPair({game,clock,when,pcm:clips[0],followup:clips[1],expected,interpret,aim,row,destinations,unconfirmed,
      proposeSkill:skills?proposeSkill:undefined});
    row.ok=true;
    return {
      colors:game.items.slice(0,2).map(i=>i.color),
      lifts:[...game.lifts],
      releases:game.events.filter(e=>e.type==='release').map(e=>e.item),
      bins:game.settled.slice(0,2),
      held:game.held,
      intent:row.decisions.at(-1).intent,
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
