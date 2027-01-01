'use strict';
// The remote runner gets only opaque keys, PCM digests and endpoint blocks.
const {align}=require('./lane-input.cjs');
const {SpeechGate}=require('../../FlagDive/solo/turns.cjs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();
const {hash}=require('./row-device.cjs');
// The first quiet interval can be an internal pause. For the full-input
// diagnostic, retain the final quiet edge and allow the entire recorded WAV.
function complete(pcm){
  const gate=new SpeechGate({});
  const padded=Buffer.concat([pcm,Buffer.alloc(32000)]);
  let endpoint;
  for(let i=0;i+640<=padded.length;i+=640){
    const before=gate.listening;
    gate.input(padded.subarray(i,i+640),i/32);
    if(before&&!gate.listening)endpoint=Math.floor(i/12800);
  }
  if(endpoint===undefined)throw Error('No voice endpoint');
  return Math.max(endpoint,Math.ceil(pcm.length/12800)-1);
}
const cases=fixtures.map((f,key)=>{
  const pcm=clips.get(f.turns[0].file);
  const {floor,quiet}=align(pcm,0);
  return {key,sha:hash(pcm),quiet:quiet+floor};
});
const transfer=fixtures.filter(f=>f.task==='transfer').map((f,key)=>{
  const pcm=clips.get(f.turns[0].file);
  return {key,sha:hash(pcm),quiet:complete(pcm)};
});
if(require.main===module)console.log(JSON.stringify(process.argv[2]==='--transfer'?transfer:cases));
module.exports={cases,transfer,complete};
