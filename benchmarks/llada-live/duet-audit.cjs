'use strict';
// Independent negative controls on private traces. No edits to raw files.
const {score}=require('./duet-score.cjs');
const {strict:assert}=require('node:assert');
const fs=require('node:fs');
const path=require('node:path');
const ids=new Set();
const hit={};
function check(arm,row){
  const a=score(row,arm);
  const key=row.events.find(e=>e.event==='start').task_id;
  assert(!ids.has(key)&&key);
  ids.add(key);
  if(!a.strict)return;
  const tamper=(name,mutate)=>{
    const copy=structuredClone(row);
    const choose=e=>copy.events.find(x=>x.event===e);
    mutate(copy,choose);
    assert(!score(copy,arm).strict,name);
    hit[name]=(hit[name]??0)+1;
  };
  tamper('pcm',(_,e)=>e('clip').sha='wrong');
  tamper('hold',(_,e)=>e('held.audio').pending=0);
  tamper('quiet',(_,e)=>e('quiet').seq++);
  tamper('closure',(r,e)=>r.events.find(x=>x.event==='step'&&x.seq===e('classification').seq).closed=0);
  tamper('authority',(_,e)=>e('route.end').revision++);
  tamper('grant',(_,e)=>e('handoff').goal+='?');
  tamper('receipt',(_,e)=>e('receipt').id='missing');
  tamper('stale',(_,e)=>e('submitted').revision--);
  tamper('readback',(_,e)=>e('verified').hash='wrong');
  tamper('finish',(_,e)=>e('cutoff').reason='error');
  tamper('disk',r=>r.document+='x');
  tamper('revived',r=>r.events.push({event:'sink',active:true,ms:r.events.at(-1).ms+1}));
  tamper('sameTickRevival',r=>{
    const off=r.events.filter(e=>e.event==='sink').at(-1);
    r.events.splice(r.events.indexOf(off)+1,0,{...off,active:true});
  });
  if(row.events.some(e=>e.tail)){
    tamper('tailBudget',r=>r.events.find(e=>e.tail).tail=3);
    tamper('tailClock',r=>r.events.find(e=>e.tail).tail_ms=-1);
    tamper('tailBinding',r=>r.events.find(e=>e.event==='step'&&!e.control).tail=1);
  }
  if(a.prepared)tamper('proposal',(_,e)=>e('proposal.start').revision++);
}
for(const arm of process.argv.slice(3)){
  const dir=process.argv[2],prefix=/^duet-(warm|drain)/.test(arm)?'fl1':arm.startsWith('duet-indexed')?'lt5':arm.startsWith('duet-positions')?'lt4':/^duet-(stock|literal|quote)/.test(arm)?'lt2':arm.startsWith('duet-fresh')?'du5':arm.startsWith('duet-initial')?'du4':arm.startsWith('duet-fast')?'du2':'du1';
  const data=fs.readFileSync(path.join(dir,prefix+'-all-'+arm+'.log'),'utf8');
  const rows=data.trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(rows.map(r=>r.index).join(),'1,2,3,4,5');
  for(const row of rows)check(arm,row);
}
console.log(JSON.stringify({unique:ids.size,rejected:hit}));
