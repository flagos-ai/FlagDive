'use strict';
const fs=require('node:fs');
const {hash}=require('./row-device.cjs');
const {pcm}=require('./desk-run.cjs');
// Only the stimulus source knows which recording follows a verified effect.
// It emits PCM samples. Neither the actor nor the model sees a task label.
function tape(key){
  if(!/^(cancel|pause|revise|backchannel|interrupt)-0[1-5]$/.test(key))throw Error('Unknown fixture');
  const overlap=/^(backchannel|interrupt)-/.test(key);
  const after=Number(process.env.LIVE_INTERRUPT_AFTER||0);
  if(!Number.isInteger(after)||after<0||after>128)throw Error('Invalid stimulus');
  let clip,index=0,offset=0,resumeAt,injectAt;
  function play(){
    const dir=process.env.LIVE_FOLLOW;
    const f=dir&&index>0?dir+'/0'+(index+1)+'.wav':overlap&&index===1&&process.env.LIVE_ALTERNATE==='yes'?
      '/lab/desk/alternate/'+key+'.wav':overlap?'/lab/voices/'+key.replace('-0','')+'-'+(index+1)+'.wav':
      '/lab/desk/stimuli/'+key+'/0'+(index+1)+'.wav';
    if(!fs.existsSync(f))return;
    if(clip)throw Error('Overlapping stimuli');
    clip=pcm(f);
    offset=0;
    index++;
  }
  play();
  return {
    overlap,
    packet(at){if(!after&&overlap&&index===1&&!clip&&!injectAt)injectAt=at+250},
    verified(count){
      if(overlap){
        if(after&&index===1&&!clip&&count===after)play();
        // In the pause arm only a pause receipt may trigger the third recording.
        if(process.env.LIVE_RESUME!=='yes'&&process.env.LIVE_FOLLOW&&index===2&&count===3&&!clip)play();
        return;
      }
      if(index===1&&count===1||index===2&&count===3&&key.startsWith("revise-"))play()},
    // A separate lab condition offers a fresh explicit reply to a
    // clarification request. No failed clip or original job is replayed.
    clarify(){
      if(index===3&&process.env.LIVE_CLARIFY==='yes'&&process.env.LIVE_FOURTH==='yes')
        resumeAt=performance.now()+1200;
    },
    paused(){
      if(index===2&&(key.startsWith('pause-')||process.env.LIVE_RESUME==='yes')||
          index===3&&process.env.LIVE_FOURTH==='yes')resumeAt=performance.now()+1200;
    },
    read(playing){
      if(injectAt&&playing&&performance.now()>=injectAt){injectAt=0;play()}
      if(resumeAt&&performance.now()>=resumeAt&&!clip){resumeAt=0;play()}
      const chunk=Buffer.alloc(640);
      if(!clip)return {chunk};
      const info=offset===0?{index,samples:clip.length/2,sha:hash(clip)}:null;
      clip.copy(chunk,0,offset,offset+640);
      offset+=640;
      if(offset>=clip.length)clip=null;
      return {chunk,info};
    }
  };
}

module.exports={tape};
