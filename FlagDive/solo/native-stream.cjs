'use strict';
const {setTimeout:delay}=require('node:timers/promises');

// Stage Manager can take over a second to finish moving a window. The early
// profile budgets a short recovery across frames instead of requiring every
// individual screenshot to be faster than the one before it.
// The age of the actual pixels is checked separately from media-clock skew.
function checkFrame(f,last,age,skew,recover=false){
  if(f.id<=(last?.id??-1)||age>350||skew>1350)throw Error('video late');
  if(recover){
    const changed=last&&last.app!==f.app;
    const limit=changed?1350:Math.max(900,(last?.limit??900)-25);
    if(skew>limit)throw Error('video late');
    return skew<300?900:limit;
  }
  if(skew>900 && (!last || (last.app===f.app && skew>=last.skew)))throw Error('video late');
}

async function png(surface){
  const t=performance.now();
  for(;;){
    try{
      const r=await surface.request('png');
      if(r.width!==980||r.height!==752||!r.png?.startsWith('iVBORw0KGgo'))throw Error('bad screenshot');
      return {...r,captured:performance.now(),cost:Math.round(performance.now()-t)};
    }catch(e){
      // Retry only temporary window/capture errors. checkFrame still gates
      // the finished capture, including retries across an app transition.
      if(performance.now()-t>1380||!['ambiguous','changed','capture','notFocused','wrongDocument'].includes(e.message))throw e;
      await delay(30);
    }
  }
}

// Sample the real window at captureHz. Request only one capture at a time.
// Every image submitted has a new capture. Never replay queued frames.
async function streamNative({voice,surface,pcm,start,note,finish,shown,captureHz,onSpeech,onSilence}){
  if(![1,5].includes(captureHz)||captureHz<voice.hz)throw Error('capture rate');
  const captureStep=50/captureHz,wireStep=50/voice.hz;
  let latest=await png(surface),pending=null,err=null,lastSent=null,count=0;
  const t0=performance.now();
  start(t0,Date.now());
  function record(f){
    const id=count++;
    latest={...f,id};
    note('capture',{id,app:f.app,capture_ms:f.cost,width:f.width,height:f.height});
  }
  record(latest);
  function prefetch(){
    if(pending||err||voice.state!=='ready')return;
    pending=png(surface).then(f=>{if(voice.state==='ready')record(f)})
      .catch(e=>{err=e}).finally(()=>{pending=null});
  }
  for(let i=0;voice.state==='ready';i++){
    const due=t0+i*20;
    if(i%50===0&&finish(i/50))break;
    const left=due-performance.now();
    if(left>0)await delay(left);
    if(voice.state!=='ready')return;
    if(err)throw err;
    if(i%captureStep===captureStep-6&&performance.now()-due<110)prefetch();
    if(i%wireStep===0){
      // Prefer the sample prepared for this boundary. Only block on a real
      // window transition or if a fresh image isn't available yet.
      if(pending)await pending;
      if(err)throw err;
      if(voice.state!=='ready')return;
      if(latest.id===lastSent?.id||performance.now()-latest.captured>320){
        prefetch();await pending;
      }
      if(err)throw err;
      if(voice.state!=='ready')return;
      const f=latest,age=performance.now()-f.captured,skew=performance.now()-due;
      const limit=checkFrame(f,lastSent,age,skew,Boolean(onSpeech)&&voice.hz===5);
      if(skew>900)note('frame.delayed',{index:i/wireStep,skew_ms:Math.round(skew),changed:lastSent.app!==f.app});
      voice.picture(f.png);
      lastSent={id:f.id,app:f.app,skew,limit};
      note('frame',{index:i/wireStep,app:f.app,capture_id:f.id,width:f.width,height:f.height,
         age_ms:Math.round(age),skew_ms:Math.round(skew),t_ms:i*20,bytes:Buffer.byteLength(f.png,'base64')});
      shown(f);
    }
    const buf=Buffer.alloc(640),pos=(i-50)*640;
    if(pos>=0&&pos<pcm.length)pcm.copy(buf,0,pos,pos+640);
    if(pos>=pcm.length)onSilence?.(buf,(pos-pcm.length)/32);
    if(!voice.input(buf))return;
    // The local switch recognizer may only hear already-submitted speech.
    if(pos>=0&&pos<pcm.length)onSpeech?.(buf,pos+640>=pcm.length);
  }
  await delay(Math.max(0,t0+voice.samples/16-performance.now()));
  voice.end();
}
module.exports={streamNative,checkFrame};
