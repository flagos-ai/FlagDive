'use strict';
// A trial owns one of these. Never infer whether the last click hit a target.
// Only the exact observation object returned by that step can carry the cue.
function pointerView(project){
  let pending;
  return {
    posted(input,next){
      pending=undefined;
      if(next?.type!=='observation'||!['CLICK','DOUBLE_CLICK','RIGHT_CLICK'].includes(input.action))return;
      const {x,y}=input;
      if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x<0||y<0)throw Error('invalid click position');
      pending={next,x,y,jpeg:next.jpeg};
    },
    take(observation){
      const cue=pending;
      pending=undefined;
      if(!cue||cue.next!==observation||cue.jpeg!==observation.jpeg)return;
      return ()=>project({jpeg:cue.jpeg,x:cue.x,y:cue.y});
    }
  };
}

// Use in a private blank renderer, never in the page under test. Both
// conditions decode and re-encode once. No part of the image is classified.
async function render({jpeg,x,y,mark}){
  const bytes=Uint8Array.from(atob(jpeg),c=>c.charCodeAt(0));
  const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
  const {width,height}=bitmap;
  const canvas=new OffscreenCanvas(width,height);
  const ctx=canvas.getContext('2d');
  try{ctx.drawImage(bitmap,0,0)}finally{bitmap.close()}
  if(!(Number.isSafeInteger(x)&&Number.isSafeInteger(y)&&x>=0&&x<width&&y>=0&&y<height))
    throw Error('click outside captured view');
  if(mark){
    // A hollow high-contrast circle leaves the central pixels visible.
    ctx.beginPath();
    ctx.arc(x+.5,y+.5,Math.max(12,Math.round(Math.min(width,height)*.024)),0,Math.PI*2);
    for(const [color,weight] of [['#fff',9],['#151515',7],['#ff3854',4]]){
      ctx.strokeStyle=color;
      ctx.lineWidth=weight;
      ctx.stroke();
    }
  }
  const blob=await canvas.convertToBlob({type:'image/jpeg',quality:.92});
  const reader=new FileReader();
  return new Promise((resolve,reject)=>{
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
module.exports={pointerView,render};
