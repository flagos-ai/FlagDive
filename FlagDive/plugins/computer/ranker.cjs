'use strict';
const {createConnection}=require('node:net');
const {randomUUID}=require('node:crypto');
const {isAbsolute}=require('node:path');

// One private Unix socket, one line per decision. No HTTP or cloud fallback.
function exchange(path,packet,signal){
  return new Promise((resolve,reject)=>{
    const conn=createConnection({path,signal});
    let text='';
    conn.setEncoding('utf8');
    conn.once('connect',()=>conn.write(JSON.stringify(packet)+'\n'));
    conn.on('data',chunk=>{
      text+=chunk;
      if(text.length>2048)return conn.destroy(Error('Oversized decision'));
      if(!text.includes('\n'))return;
      conn.destroy();
      try{resolve(JSON.parse(text))}catch(e){reject(e)}
    });
    conn.on('error',reject);
    conn.on('close',()=>reject(Error('Incomplete decision')));
  });
}

// Rank routes, never arguments. Do not forward window text, filenames,
// frames, recordings, tool identifiers or the contents of a write.
function routes(targets,views,current){
  const criteria={};
  for(const [alias,grant] of Object.entries(targets)){
    if(!/^[a-z][a-z0-9_]{0,30}$/.test(alias))throw Error('Invalid window alias');
    if(grant.openText&&current===alias&&!views.has('source'))
      criteria.open_text='Open an authorized text source to read its contents';
    if(!views.has(alias)&&!grant.write)criteria['focus_'+alias]='Inspect unread window '+alias;
    if(grant.write)criteria['type_'+alias]='Provide the requested text to '+alias+' if evidence is sufficient';
  }
  criteria.review='Recheck evidence if the next action is unclear';
  return {state:{current,seen:[...views.keys()],has_text:!!views.get(current)},criteria};
}

function createRanker(model,path,note,send=exchange){
  if(!['bison','glide'].includes(model)||!isAbsolute(path))throw Error('Invalid decision endpoint');
  return async function rank(input,signal){
    signal.throwIfAborted();
    const id=randomUUID(),start=performance.now();
    const packet={...input,model,id};
    note('decision.start',{id,model,options:Object.keys(input.criteria)});
    const deadline=AbortSignal.any([signal,AbortSignal.timeout(2000)]);
    try{
      const r=await send(path,packet,deadline);
      deadline.throwIfAborted();
      if(r.id!==id||r.model!==model||typeof r.choice!=='string'||!Object.hasOwn(input.criteria,r.choice)
         ||!Number.isFinite(r.inference_ms)||r.inference_ms<0)throw Error('Invalid decision');
      note('decision.result',{id,model,choice:r.choice,inference_ms:r.inference_ms,
        elapsed_ms:Math.round(performance.now()-start)});
      const [action,...rest]=r.choice.split('_');
      if(action==='review')return '重新核对当前证据再决定。';
      if(r.choice==='open_text')return '优先考虑 open_text 读取内容。';
      return '优先考虑 '+action+'，目标 '+rest.join('_')+'，参数按语音要求确定。';
    }catch{
      note('decision.unavailable',{id,model,elapsed_ms:Math.round(performance.now()-start),
        reason:signal.aborted?'cancelled':deadline.aborted?'timeout':'invalid or unreachable'});
      signal.throwIfAborted();
    }
  };
}
module.exports={createRanker,routes};
