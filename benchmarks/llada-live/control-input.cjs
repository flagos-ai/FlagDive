'use strict';
// Recompute boundaries from PCM. Only hashes and timing go to the probe.
const {align}=require('./lane-input.cjs');
const {audio}=require('./replay.cjs');
const {variants}=require('./fixtures.cjs');
const {createHash}=require('node:crypto');
const {matrix}=require('./phase-input.cjs');

function controls(){
  const slots=matrix(require('./lane-input.json')).filter(x=>!x.offset);
  const {clips}=audio(true);
  for(const item of variants.flatMap(f=>f.turns)){
    const b=clips.get(item.file);
    const sha=createHash('sha256').update(b).digest('hex');
    const first=align(b,0);
    const selected=align(b,(400-first.offset/16)%400);
    if(selected.offset!==0)throw Error('Failed to align input');
    slots.push({sha,...selected});
  }
  return [...new Map(slots.map(({sha,phase,floor,quiet})=>[sha,{sha,start:floor*6400-phase*16,quiet}])).values()];
}
if(require.main===module)console.log(JSON.stringify(controls()));
module.exports={controls};
