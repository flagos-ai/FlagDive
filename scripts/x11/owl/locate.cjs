'use strict';
const {execFile}=require('node:child_process');

function snapshot(executable,stamp,signal){
  return new Promise((resolve,reject)=>{
    const child=execFile(executable,['--snapshot','isolated'],{signal,timeout:1500,maxBuffer:4000000},(err,stdout)=>{
      try{
        if(err)throw err;
        const {frame,png}=JSON.parse(stdout);
        if(typeof frame!=='string'||!/^[a-f0-9]{64}$/.test(frame)||typeof png!=='string'||!png.startsWith('iVBOR'))
          throw Error('Bad image');
        resolve({frame,png});
      }catch{reject(Error('Snapshot unavailable'))}
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(stamp);
  });
}

// Only a local operator can configure the SSH forward. No model-supplied URL,
// mouse action, second agent loop, or fallback to the original point.
function createLocator(profile,executable,note,capture=snapshot,request=fetch){
  const accelerated=profile==='4b-sglang';
  const size=accelerated?'4b':profile;
  if(!['2b','4b'].includes(size))throw Error('Unknown locator');
  const url='http://127.0.0.1:'+(accelerated?51282:size==='2b'?51279:51280)+'/locate';
  return async({target,stamp,id,signal})=>{
    if(typeof target!=='string'||!target.trim()||target.length>128||/\p{C}|<\|/u.test(target))
      throw Error('Invalid target');
    const start=performance.now();
    const bounded=AbortSignal.any([signal,AbortSignal.timeout(4500)]);
    const {frame,png}=await capture(executable,stamp,bounded);
    bounded.throwIfAborted();
    const captured=performance.now();
    const res=await request(url,{method:'POST',redirect:'error',signal:bounded,
      headers:{'Content-Type':'application/json'},body:JSON.stringify({target,frame,png})});
    if(!res.ok||Number(res.headers.get('content-length'))>512)throw Error('Locator failed');
    const data=await res.json();
    bounded.throwIfAborted();
    const xy=data.point;
    if(data.size!==size||data.frame!==frame||Object.keys(data).sort().join()!=='frame,inference_ms,point,size'||
       !Number.isSafeInteger(data.inference_ms)||data.inference_ms<0||
       (xy!==null&&(!Array.isArray(xy)||xy.length!==2||!xy.every(v=>Number.isInteger(v)&&v>=0&&v<=1000))))
      throw Error('Invalid locator reply');
    note('locator.result',{id,size,point:xy,inference_ms:data.inference_ms,
      capture_ms:Math.round(captured-start),elapsed_ms:Math.round(performance.now()-start)});
    return xy?{point:xy.join(','),frame}:null;
  };
}
module.exports={createLocator};
