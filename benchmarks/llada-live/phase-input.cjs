'use strict';
// Align the detected speech onset, not the start of the WAV.
const {align}=require('./lane-input.cjs');
const {clips}=require('./replay.cjs').audio();
const {createHash}=require('node:crypto');
const hash=b=>createHash('sha256').update(b).digest('hex');
function matrix(items){
  const pcm=new Map([...clips.values()].map(b=>[hash(b),b]));
  return items.flatMap(({key,sha,phase,offset},i)=>{
    if(i!==key||!pcm.has(sha))throw Error('Invalid binding');
    return [0,100,200,300].map(at=>{
      const b=align(pcm.get(sha),(phase+at-offset/16+400)%400);
      if(b.offset!==at*16)throw Error('Unexpected VAD alignment');
      return {key:4*key+at/100,sha,...b};
    });
  });
}
if(require.main===module)console.log(JSON.stringify(matrix(require('./lane-input.json'))));
module.exports={matrix};
