'use strict';
const {matrix}=require('./phase-input.cjs');
const {digest,label}=require('./phase-route.cjs');
const {fixtures}=require('./fixtures.cjs');
const fs=require('node:fs');
const tasks=['backchannel','interrupt','pause','cancel','revise','resume'];
const clean=s=>s.normalize('NFKC').replace(/[\p{P}\s]/gu,'');
function pair(results){
  let n=0;
  const used=new Set(),out=[];
  for(const c of matrix(require('./lane-input.json'))){
    const task=tasks[Math.floor(c.key/20)],index=1+Math.floor(c.key/4)%5;
    const f=fixtures.find(x=>x.task===(task==='resume'?'pause':task)&&x.trial===index);
    const ref=f.turns[task==='resume'?2:1].text;
    for(const profile of ['query','plain'])for(const muted of [false,true]){
      const id=profile+':'+c.quiet;
      if(muted&&used.has(id))continue;
      if(muted)used.add(id);
      const r=results[n++];
      if(!r||r.key!==c.key||r.profile!==profile||r.muted!==muted)throw Error('Unmatched probe '+n);
      if(r.status==='closed'&&(!r.goal||r.errors!==0||r.handoffs!==1||
         r.delta<0||r.ticks!==c.quiet+r.delta+1))throw Error('Admission mismatch');
      const goal=r.status==='closed'?label(r.goal):'';
      out.push({profile,task:muted?'silence':task,index:muted?null:index,phase:muted?null:c.offset/16,
        endpoint:c.quiet,status:r.status,extra:r.delta,literal:!!goal&&!muted&&clean(goal)===clean(ref),
        digest:goal?digest(goal):'',goal});
    }
  }
  if(n!==results.length)throw Error('Unmatched output');
  return out;
}
function eligible(x){return x.task!=='resume'&&!!x.goal}
function prompts(rows){return [...new Set(rows.filter(eligible).map(x=>x.goal))]}
function score(rows,replies,changeFirst=false){
  const keys=prompts(rows);
  const map=new Map(replies.map((r,i)=>[digest(keys[i]),r]));
  if(replies.length!==keys.length||replies.some((r,i)=>!!r.changeFirst!==changeFirst||r.hash!==digest(keys[i])||!r.error&&!r.id))throw Error('Reply mismatch');
  return rows.map(x=>{
    const {goal,...base}=x;
    const r=eligible(x)?map.get(digest(goal)):null;
    const intent=r?.intent||(r?'error':'none');
    const want=({backchannel:'ack',interrupt:'mute'})[x.task]||x.task;
    return {...base,proposed:r?.proposed,intent,strict:x.task==='resume'?null:intent===want,
      wrongGrant:['ack','mute','carry'].includes(intent)&&intent!==want&&!(want==='mute'&&intent==='carry')};
  });
}
if(require.main===module){
  const read=path=>fs.readFileSync(path,'utf8').trim().split('\n').map(JSON.parse);
  const rows=pair(read(process.argv[2]));
  if(!process.argv[3])for(const goal of prompts(rows))console.log(JSON.stringify(goal));
  else{
    const data=score(rows,read(process.argv[3]),process.argv[4]==='--change-first');
    console.log(Object.keys(data[0]).join(','));
    for(const r of data)console.log(Object.values(r).join(','));
  }
}
module.exports={pair,score,prompts};
