'use strict';
// Join the independent voice and camera clocks after the run. Never shipped.
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {score}=require('./desk-score.cjs');
const sha=s=>createHash('sha256').update(s).digest('hex');

function grade(row,expected,pcm){
  if(row.arm!=='D')throw Error('Expected D only');
  const {events}=row;
  const one=k=>{
    const list=events.filter(e=>e.event===k);
    return list.length===1?list[0]:null;
  };
  const start=one('start'),drain=one('voice.drained'),end=one('voice.done');
  const stop=one('voice.cutoff'),vis=one('vision.start'),hand=one('handoff'),post=one('injected');
  const base=start?.ms+pcm.length/32;
  const time=e=>e&&Number.isFinite(base)?Math.round(e.ms-base):null;
  const voice=Boolean(start?.profile==='gui'&&start.samples===pcm.length/2&&start.sha===sha(pcm)&&
    drain?.sent>0&&drain.sent*6400>=start.samples&&drain.sent===drain.accepted&&
    drain.seen===drain.sent&&end?.errors===0&&end.code===0&&row.status===0);
  const linked=Boolean(hand&&typeof hand.goal==='string'&&hand.goal.trim()&&start&&
    hand.ms>=start.ms&&post&&post.seq===hand.seq&&post.digest===sha(hand.goal)&&
    post.ms>=hand.ms&&post.ms>=base&&vis?.samples===0&&vis.sha===sha('')&&vis.ms>=post.ms&&
    stop&&
    events.filter(e=>['tool_call','submitted','device'].includes(e.event))
      .every(e=>e.ms>=vis.ms&&e.ms<=stop.ms));
  const result=score(row,expected,pcm);
  const strict=Boolean(result.completed&&linked&&voice&&stop.reason==='vision-closed'&&
    stop.ms>=one('done')?.ms);
  return {...result,voice,linked,handoff_ms:time(hand),injected_ms:time(post),
    waited:!!one('await.finish'),released:one('finish.fence')?.ok===true,
    voice_chunks:drain?.sent,voice_stop:stop?.reason,strict};
}

if(require.main===module){
  const {fixtures}=require('./fixtures.cjs');
  const {clips}=require('./replay.cjs').audio();
  const indices=new Set();
  for(const path of process.argv.slice(2)){
    const row=JSON.parse(fs.readFileSync(path,'utf8'));
    if(indices.has(row.index))throw Error('Duplicate trial');
    const f=fixtures.find(e=>e.task==='transfer'&&e.trial===row.index);
    const result=grade(row,f.judge.rows[0],clips.get(f.turns[0].file));
    if(!indices.size)console.log(Object.keys(result).join(','));
    indices.add(row.index);
    console.log(Object.values(result).join(','));
  }
}
module.exports={grade};
