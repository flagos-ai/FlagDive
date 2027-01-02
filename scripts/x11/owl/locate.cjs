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
  // Bind negotiation to this worker only. Never resubmit a failed lookup.
  let sourceJPEG=false;
  return async({target,stamp,id,signal})=>{
    if(typeof target!=='string'||!target.trim()||target.length>128||/\p{C}|<\|/u.test(target))
      throw Error('Invalid target');
    const start=performance.now();
    const bounded=AbortSignal.any([signal,AbortSignal.timeout(4500)]);
    const allowJPEG=sourceJPEG;
    const {frame,png,jpeg}=await capture(executable,stamp,bounded,allowJPEG);
    bounded.throwIfAborted();
    const captured=performance.now();
    if(jpeg!==undefined){
      if(!allowJPEG||png!==undefined||frame!==stamp||typeof jpeg!=='string'||jpeg.length>4000000||
         !jpeg.startsWith('/9j/')||require('node:crypto').createHash('sha256').update(jpeg,'base64').digest('hex')!==frame)
        throw Error('Invalid source JPEG');
      sourceJPEG=false;
    }else if(typeof png!=='string'||!png)throw Error('Missing snapshot');
    const res=await request(url,{method:'POST',redirect:'error',signal:bounded,
      headers:{'Content-Type':'application/json'},body:JSON.stringify({target,frame,png,jpeg})});
    if(!res.ok||Number(res.headers.get('content-length'))>512)throw Error('Locator failed');
    const data=await res.json();
    bounded.throwIfAborted();
    const xy=data.point;
    if(data.size!==size||data.frame!==frame||Object.keys(data).sort().join()!=='frame,inference_ms,point,size'||
       !Number.isSafeInteger(data.inference_ms)||data.inference_ms<0||
       (xy!==null&&(!Array.isArray(xy)||xy.length!==2||!xy.every(v=>Number.isInteger(v)&&v>=0&&v<=1000))))
      throw Error('Invalid locator reply');
    sourceJPEG=res.headers.get('X-FlagDive-Source-JPEG')==='sha256';
    note('locator.result',{id,size,point:xy,inference_ms:data.inference_ms,
      encoding:jpeg?'jpeg':'png',encoded_bytes:(jpeg??png).length,
      capture_ms:Math.round(captured-start),elapsed_ms:Math.round(performance.now()-start)});
    return xy?{point:xy.join(','),frame}:null;
  };
}
// Resolve a description against exactly the image the actor received.
// The controller supplies only a format conversion and an isolated re-read.
function screenshotLocator({encode,read,note,request}){
  const digest=jpeg=>require('node:crypto').createHash('sha256').update(jpeg).digest('hex');
  const locate=createLocator('4b-sglang',null,note,async(_,jpeg,signal)=>{
    signal.throwIfAborted();
    return {frame:digest(jpeg),png:await encode(jpeg,signal)};
  },request);
  return async({jpeg,target,id,signal})=>{
    signal.throwIfAborted();
    const hit=await locate({target,stamp:jpeg,id,signal});
    let latest;
    try{latest=await read(signal)}catch{throw Error('scene_changed')}
    signal.throwIfAborted();
    if(jpeg!==latest)throw Error('scene_changed');
    return hit?.point??null;
  };
}
module.exports={createLocator,screenshotLocator};
