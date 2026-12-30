'use strict';
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {setTimeout:delay}=require('node:timers/promises');

class Surface {
 constructor(binary,doc,img){
   this.pending=[];
   const child=this.child=spawn(binary,[doc,img],{stdio:['pipe','pipe','ignore']});
   for(const ev of ['error','close'])child.once(ev,()=>this.close());
   child.stdin.on('error',()=>this.close());
   createInterface({input:child.stdout}).on('line',line=>{
     let item=this.pending.shift();if(!item)return;
     clearTimeout(item.timer);
     try{const r=JSON.parse(line);if(r.error)item.reject(Error(r.error));else item.resolve(r)}
     catch{item.reject(Error('surface protocol'))}
   });
 }
 request(cmd){
   if(this.closed||this.pending.length>4)return Promise.reject(Error('surface unavailable'));
   return new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>this.close(),3000);
     this.pending.push({timer,resolve,reject});
     this.child.stdin.write(cmd+'\n');
   });
 }
 close(){
   if(this.closed)return;
   this.closed=true;
   for(const {reject,timer} of this.pending){clearTimeout(timer);reject(Error('surface stopped'))}
   this.pending=[];this.child.stdin.end();
   const p=this.child;
   setTimeout(()=>{if(p.pid>0&&p.exitCode===null&&p.signalCode===null)p.kill()},500).unref();
 }
}
async function capture(surface){
 const begin=performance.now();
 for(;;){
   try{
     const r=await surface.request('capture');
     const rgb=Buffer.from(r.rgb,'base64');
     if(!rgb.length||rgb.length!==r.width*r.height*3)throw Error('invalid pixels');
     return {rgb,width:r.width,height:r.height,app:r.app,captured:performance.now(),cost:Math.round(performance.now()-begin)};
   }catch(e){
     // The active app can change ~0.7 s before its window finishes moving.
     // Retry only the same guarded capture. Never reuse the previous window.
     if(performance.now()-begin>610||!['ambiguous','notFocused','wrongDocument','changed','capture'].includes(e.message))throw e;
     await delay(35);
   }
 }
}

// One fresh capture per second. Prepare at most one image and keep sending
// 20-ms PCM on time. Do not play back a stale frame queue after a stall.
async function stream({voice,surface,pcm,start,note,finish,shown}){
 const warm=await capture(surface);
 const t0=performance.now();
 start(t0,Date.now());
 let pending=Promise.resolve(warm);
 for(let i=0;voice.state==='ready';i++){
   const offset=i*20;
   if(i%50===0&&finish(i/50))break;
   let sleep=t0+offset-performance.now();
   if(sleep>0)await delay(sleep);
   if(voice.state!=='ready')return;
   if(i%50===45)pending=capture(surface).catch(e=>({error:e}));
   if(i%50===0){
     const f=await pending;if(f.error)throw f.error;
     const age=Math.round(performance.now()-f.captured);
     const skew=performance.now()-t0-offset;
     if(age>350||skew>720)throw Error('video late');
     if(skew>450)note('frame.delayed',{index:i/50,skew_ms:Math.round(skew)});
     if(voice.state!=='ready')return;
     voice.picture(f.rgb,f.width,f.height);
     note('frame',{index:i/50,app:f.app,width:f.width,height:f.height,capture_ms:f.cost,age_ms:age,
       skew_ms:Math.round(performance.now()-t0-offset)});
     shown?.(f);
   }
   const chunk=Buffer.alloc(640),pos=(i-50)*640;
   if(pos>=0&&pos<pcm.length)pcm.copy(chunk,0,pos,pos+640);
   if(!voice.input(chunk))return;
 }
 await delay(Math.max(0,t0+voice.samples/16-performance.now()));
 voice.end();
}
module.exports={Surface,stream};
