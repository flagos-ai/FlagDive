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
import {innata,innataModel,beltMode} from './innata-client.mjs';
import {sortPair,cases} from './sorting.mjs';
import {orderScopes,queueCases,queueColors} from './redirects.mjs';

// A proposal session cannot move the arm. Only an empty place session
// may ask again, with a fresh image and the same order.
export async function requestQueuePlace(propose,order,row){
  try{return await propose()}
  catch(error){
    if(error.message!=='No action proposed')throw error;
    (row.emptyPlaceSessions??=[]).push(order);
    return propose();
  }
}

export async function runPair({create,transport,python,dir,when,row,parent,destinations=['A','A'],unconfirmed=false,
  skills=false,seed=17,ticks=2000,sequence,scoped=false,queued=false,beltAdapter}){
  if(beltAdapter!==undefined&&(!beltAdapter||!dir||skills||!parent))
    throw Error('Belt adapter requires a live order');
  if(queued&&parent){
    if(!scoped||seed!==17||when!=='transit'||sequence?.length!==1||
       !Object.hasOwn(queueCases,sequence[0])||destinations.length!==3||
       destinations.some((bin,i)=>bin!==['A','A','C'][i]))throw Error('Invalid desktop queue');
  }else if(queued)destinations=['A','A','C'];
  const size=destinations.length,fixtures=queued?queueCases:orderScopes;
  const colors=queued?queueColors(seed):['red','blue'];
  const game=await create({level:1,seed});
  let camera;
  try{
    prepare(game,ticks,true,true);
    if(sequence){
      row.shapes=game.items.slice(0,size).map(i=>i.shape);
      if(colors.some((color,i)=>game.items[i].color!==color))throw Error('Unexpected parcel order');
    }
    // Defer the third arrival until the first two parcels clear the belt.
    game.cfg={...game.cfg,interval:60};
    const audio=async key=>{
      const pcm=wavPCM(await readFile(join(dir,key+'.wav')));
      if(pcm.length>32000*8)throw Error('Voice clip exceeds 8 seconds');
      return pcm;
    };
    const clips=await Promise.all((sequence??[cases[when]]).map(key=>dir?audio(key):Buffer.alloc(1280,42)));
    const expected=sequence?.map(key=>scoped?fixtures[key].intent:key.at(-1));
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
      const predict=async input=>{
        if(!beltAdapter)return locate(input,transport,200);
        parent.guard();
        const prediction=await innata(beltAdapter,input,true);
        parent.guard();
        Object.assign(view,{model:innataModel,mode:beltMode,color:input.color,
          beltPoint:prediction.beltPoint,request_ms:prediction.request_ms});
        return prediction;
      };
      return visualAim({clock,camera:capture,initial,predict,
        color:colors[item],row:view,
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
      const color=colors[step.item];
      const depositing=step.kind==='deposit';
      // The single-transfer prompt assumes bin A and paused physics. A
      // queued pick must not commit to a bin before the deposit is read.
      const taskPrompt=depositing?
        'Current order: deposit the '+color+' parcel in bin '+step.bin+'. Gripper commanded closed. '+
        'Call place once with the destination from the order. Do not narrate.':
        queued?'Pick the '+color+' parcel on the moving horizontal conveyor belt. Ignore parcels already in bins. '+
          'Gripper open. Call pick once at the parcel center in the current image. '+
          'Coordinates range from (0,0) top left to (1000,1000) bottom right. The belt runs near y=500. Do not narrate.':
        instruction('skill',color,true,frame,[]);
      const available=depositing||queued?tools.filter(t=>t.name===(depositing?'place':'pick')):tools;
      const propose=()=>clock.during(async()=>{
        const jpeg=await capture();
        const action=await proposeAction({arm:'skill',jpeg,tools:available,taskPrompt},transport);
        return {...action,jpeg};
      });
      return queued&&depositing?requestQueuePlace(propose,step.order,row):propose();
    }
    async function interpret(restart,start,index=0,orderNumbers){
      if(!dir){
        for(let i=0;i<100;i++)game.tick();
        return {intent:restart?'resume':expected?.[index]??cases[when]};
      }
      const clip=restart?resume:clips[index];
      const result=await clock.during(async()=>listen({jpeg:await capture(),pcm:clip,start,scoped,orderNumbers},transport));
      return {...result,pcm_sha256:createHash('sha256').update(clip).digest('hex')};
    }
    await sortPair({game,clock,when,parent,pcm:clips[0],followup:clips[1],expected,interpret,aim,row,destinations,unconfirmed,
      scopeCase:scoped?fixtures[sequence[0]]:undefined,queued,
      proposeSkill:skills?proposeSkill:undefined});
    row.ok=true;
    return {
      ...(queued&&parent?{changed:row.turns[0].changed,disposition:row.turns[0].disposition,
        stale:row.stale,stale_rejected:row.turns[0].stale_rejected}:{}),
      colors:game.items.slice(0,size).map(i=>i.color),
      lifts:[...game.lifts],
      releases:game.events.filter(e=>e.type==='release').map(e=>e.item),
      bins:game.settled.slice(0,size),
      held:game.held,
      intent:row.decisions.at(-1).intent,
      settled:game.events
        .filter(e=>e.type==='settle'&&e.item>=0&&e.item<size&&['A','B','C'].includes(e.where))
        .sort((a,b)=>a.item-b.item)
        .map(e=>e.where)
    };
  }catch(e){
    row.ok=false;
    row.error=e.message.slice(0,180);
    row.bins=game.settled.slice(0,size);
    const releases=game.events.filter(e=>e.type==='release').map(e=>e.item);
    row.duplicates=releases.length-new Set(releases).size;
    row.releases=releases;
    throw e;
  }finally{camera?.close();game.dispose()}
}
