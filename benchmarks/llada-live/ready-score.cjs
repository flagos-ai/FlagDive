'use strict';
// Local judge. Measure each read-back, never infer a save from a key.
const fs=require('node:fs');
const {grade}=require('./rows-score.cjs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();
const ms=(a,b)=>Number.isFinite(a-b)?Math.round(a-b):null;

function sequence(edges,ready){
  const markers=['paste_submit','paste_return',...(ready?['modified']:[]),
    'save_submit','save_return','disk_seen',...(ready?['clean']:[])];
  return !!edges&&markers.every((k,i)=>Number.isSafeInteger(edges[k])&&
    (!i||edges[k]>=edges[markers[i-1]]))&&
    !Object.keys(edges).some(k=>!markers.includes(k));
}

function audit(row,ready,checkpoint=false,serial=false){
  const {task,index}=row;
  if(!['pause','revise'].includes(task))throw Error('Wrong task');
  const f=fixtures.find(x=>x.task===task&&x.trial===index);
  const base=grade(row,f,clips,serial?'serial':checkpoint?'checkpoint':task==='pause'?'recover':'original');
  const events=row.events,one=(kind,id)=>events.find(x=>x.event===kind&&x.id===id);
  const all=kind=>events.filter(x=>x.event===kind);
  const start=all('start')[0];
  const changes=all('verified').filter(x=>x.status==='saved');
  const count=task==='pause'?4:6;
  const valid=changes.length===count&&changes.every(x=>sequence(one('device',x.id)?.edges,ready));
  const action=changes.map((e,i)=>{
    const call=one('tool_call',e.id),submission=one('submitted',e.id),receipt=one('receipt',e.id);
    const edges=one('device',e.id)?.edges;
    const vision=all('vision').find(v=>v.revision===e.revision&&v.ms<=call?.ms&&
      v.ms>=(i?changes[i-1].ms:start.ms));
    const clip=all('clip').filter(c=>c.ms<=call?.ms).at(-1);
    const grant=all('handoff').find(x=>x.revision===e.revision);
    const end=start.ms+clip?.offset+clip?.samples/16;
    return {step:i+1,turn:clip?.index,verified_ms:ms(e.ms,end),grant_ms:ms(grant?.ms,end),
      model_ms:ms(call?.ms,vision?.ms),execution_ms:ms(e.ms,call?.ms),
      paste_to_disk_ms:ms(edges?.disk_seen,edges?.paste_submit),
      fresh:!!(vision&&submission&&vision.frame<=submission.frame&&
        (!i||vision.frame>one('submitted',changes[i-1].id)?.frame)&&receipt)};
  });
  const strict=!!(base.strict&&!start.split&&!start.scope&&valid&&action.every(x=>x.fresh));
  return {base,valid,strict,action};
}
if(require.main===module){
  const [mode,file]=process.argv.slice(2);
  if(!['fixed','ready','checkpoint','serial'].includes(mode))throw Error('Choose fixed or ready');
  const rows=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
  if(rows.length!==5||rows.some((x,i)=>x.index!==i+1||x.task!==rows[0].task))throw Error('Incomplete set');
  let header=false;
  for(const row of rows){
    const {base,valid,strict,action}=audit(row,mode!=='fixed',mode==='checkpoint',mode==='serial');
    for(const item of action.length?action:[{}]){
      const result={mode,task:row.task,index:row.index,base:base.strict,valid,strict,
        step:null,turn:null,verified_ms:null,grant_ms:null,model_ms:null,execution_ms:null,
        paste_to_disk_ms:null,fresh:false,...item};
      if(!header)console.log(Object.keys(result).join(','));
      header=true;
      console.log(Object.values(result).join(','));
    }
  }
}
module.exports={sequence,audit};
