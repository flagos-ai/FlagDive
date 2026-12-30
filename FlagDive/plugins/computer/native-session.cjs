'use strict';
const {spawn}=require('node:child_process');
const {resolve}=require('node:path');

// Task-private stdin/stdout. No daemon, network listener or desktop-wide
// cache. A closed transport never replays the operation whose outcome was lost.
function nativeSession(root,{launch=spawn,timeout=4500}={}){
  const binary=resolve(__dirname,'../../../.build/Accessibility');
  let worker,pending,closed=false;
  function stop(error){
    const child=worker;
    worker=undefined;
    if(child){child.stdin.destroy();child.kill()}
    pending?.finish(error);
  }
  function start(){
    const child=worker=launch(binary,[root,'--session'],{stdio:['pipe','pipe','ignore']});
    const fail=()=>{if(child===worker)stop(Error('AX helper stopped'))};
    child.on('error',fail);child.once('exit',fail);
    child.stdin.on('error',fail);child.stdout.on('error',fail);
    let data='';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',part=>{
      if(child!==worker)return;
      if(!pending||data.length+part.length>256*1024)return fail();
      data+=part;
      if(!data.includes('\n'))return;
      let row;
      try{row=JSON.parse(data)}catch{return fail()}
      data='';
      pending.finish(row?.ok?null:Error('AX '+(row?.error||'unavailable')),row);
    });
  }
  function invoke(base,request,signal){
    return new Promise((accept,reject)=>{
      if(closed||base!==root||pending)throw Error('AX session unavailable');
      signal.throwIfAborted();
      const line=JSON.stringify(request)+'\n';
      if(Buffer.byteLength(line)>65536)throw Error('AX request limit');
      if(!worker)start();
      const abort=()=>stop(signal.reason||Error('Cancelled'));
      const timer=setTimeout(()=>stop(Error('AX request timeout')),timeout);
      signal.addEventListener('abort',abort,{once:true});
      pending={finish(error,row){
        clearTimeout(timer);signal.removeEventListener('abort',abort);
        pending=undefined;
        if(error)reject(error);else accept(row);
      }};
      worker.stdin.write(line);
    });
  }
  return {invoke,close(){closed=true;stop(Error('AX session closed'))}};
}
module.exports={nativeSession};
