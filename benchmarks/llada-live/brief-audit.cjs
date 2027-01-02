'use strict';
// No inference or execution. Bind independent model sessions to the PCM manifest.
const {score}=require('./phase-audit.cjs');
const {digest,label}=require('./phase-route.cjs');
const {fixtures}=require('./fixtures.cjs');
const {matrix}=require('./phase-input.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const classes=['backchannel','interrupt','pause','cancel','revise','resume'];
const clean=s=>s.normalize('NFKC').replace(/[\p{P}\s]/gu,'');
function expand(records,second=false){
  const profiles=second?['cue','clean','agent','prompt']:['query','brief','handoff','both'];
  const seen=new Map(),rows=[];
  let n=0;
  for(const slot of matrix(require('./lane-input.json')).filter(s=>!s.offset)){
    const task=classes[Math.floor(slot.key/20)],index=1+Math.floor(slot.key/4)%5;
    const source=fixtures.find(x=>x.trial===index&&x.task===(task==='resume'?'pause':task));
    const ref=source.turns[task==='resume'?2:1].text;
    for(const muted of [false,true]){
      const key=muted?'silence/'+slot.quiet:slot.sha+'/'+(6400*slot.floor-16*slot.phase)+'/'+slot.quiet;
      const prior=seen.get(key);
      if(muted&&prior)continue;
      for(const [i,mode] of profiles.entries()){
        const id=prior?prior.start+i:n++;
        const r=records[id];
        assert.equal(r.key,prior?.key??slot.key);
        assert.equal(r.mode,mode);
        assert.equal(r.muted,muted);
        const closed=r.status==='closed';
        assert.equal(Boolean(r.goal),closed);
        if(closed)assert(r.delta>=0&&!r.errors.length&&r.tail>=0&&r.tail<=2);
        if(r.status==='exhausted')assert.equal(r.tail,2);
        const goal=label(r.goal);
        rows.push({id,profile:mode,task:muted?'silence':task,index:muted?null:index,
          endpoint:slot.quiet,status:r.status,extra:r.delta,tail:r.tail,
          literal:!!goal&&!muted&&clean(goal)===clean(ref),digest:goal?digest(goal):'',goal});
      }
      if(!prior)seen.set(key,{key:slot.key,start:n-profiles.length});
    }
  }
  assert.equal(n,records.length);
  return rows;
}
function compare(rows,replies){
  // Each label is probed twice, including controls. No second vote is
  // independent data from a new recording.
  const seen=new Set();
  for(const [i,r] of replies.entries()){
    assert.equal(r.repair,!!(i%2));
    assert(!r.first||r.repair);
    for(const call of [r.first,r].filter(Boolean)){
      if(call.error)continue;
      assert(call.id&&!seen.has(call.id),'Missing or reused route');
      seen.add(call.id);
    }
  }
  const side=flag=>score(rows,replies.filter(r=>r.repair===flag),true);
  const first=side(false),second=side(true);
  const reviewed=new Set(replies.filter(r=>r.first).map(r=>r.hash));
  return first.map((x,i)=>{
    const r=second[i];
    return {...x,reviewed:x.task!=='resume'&&reviewed.has(x.digest),
      repair_proposed:r.proposed,repair_intent:r.intent,repair_strict:r.strict,
      repair_wrong:r.wrongGrant};
  });
}
const read=file=>fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
if(require.main===module){
  const a=read(process.argv[2]),b=read(process.argv[3]);
  const rows=[...expand(a),...expand(b,true).map(r=>({...r,id:r.id+a.length}))];
  if(!process.argv[4]){
    for(const goal of require('./phase-audit.cjs').prompts(rows))console.log(JSON.stringify(goal));
  }else{
    const data=compare(rows,read(process.argv[4]));
    console.log(Object.keys(data[0]).join(','));
    for(const r of data)console.log(Object.values(r).join(','));
  }
}
module.exports={expand,compare};
