'use strict';
// Fixture player. Both listeners see exactly the same successive 20 ms blocks.
// The recognizer never receives the task name, expected app, or answer.
const fs=require('node:fs'),path=require('node:path');
function load(task){
 if(!['A2','B2','C3'].includes(task))throw Error('unknown fixture');
 const wav=fs.readFileSync(path.join(__dirname,'spoken-'+task+'.wav'));
 const i=wav.indexOf('data',36);
 if(wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE'||
   wav.readUInt16LE(20)!==1||wav.readUInt16LE(22)!==1||wav.readUInt32LE(24)!==16000||
   wav.readUInt16LE(34)!==16||i<0)throw Error('invalid fixture');
 const n=wav.readUInt32LE(i+4);
 if(n%2||n<32000||n>960000||n+i+8>wav.length)throw Error('invalid length');
 return wav.subarray(i+8,i+8+n);
}
function replay(pcm,feed,notify,end){
 let n=0,timer,start=performance.now(),lag=0;
 const pump=()=>{
   const frame=Buffer.alloc(640),pos=(n-50)*640;
   lag=Math.max(lag,performance.now()-start-n*20);
   if(pos===0)notify('clip',{duration_ms:pcm.length/32});
   if(pos>=0&&pos<pcm.length)pcm.copy(frame,0,pos,pos+640);
   if(pos>=pcm.length+32000*9){notify('replay_done',{max_lag_ms:Math.round(lag)});end();return}
   if(!feed(frame))return;
   timer=setTimeout(pump,Math.max(0,start+(++n)*20-performance.now()));
 };
 timer=setTimeout(pump,0);
 return ()=>clearTimeout(timer);
}
module.exports={load,replay};
