'use strict';
// Software playout experiment only. Reuse the task ledger checks on all writes.
const {grade}=require('./rows-score.cjs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();
const fs=require('node:fs');

function measure(row){
  const f=fixtures.find(x=>x.trial===row.index&&x.task===row.task);
  if(!f||!['backchannel','interrupt'].includes(row.task))throw Error('Wrong collection');
  const base=grade(row,f,clips,'typed');
  const all=k=>row.events.filter(e=>e.event===k);
  const clip=all('clip')[1],clear=all('cleared')[0],fence=all('fence').find(e=>e.reason==='speech');
  const first=all('sink').find(e=>e.active);
  const off=all('sink').find(e=>e.ms>=clear?.ms&&!e.active);
  const on=all('sink').find(e=>e.ms>clear?.ms&&e.active);
  // Clip events fire when the first block has arrived. The input waveform
  // itself starts 20 ms earlier on the client clock.
  const at=all('start')[0]?.ms+clip?.offset;
  const end=all('cutoff')[0],observed=end?.ms-(at+clip?.samples/16);
  const effects=all('verified').filter(e=>e.status==='saved');
  const final=all('verified').at(-1);
  const overlapping=!!(first&&clip?.playing&&clear?.active&&fence&&off);
  const physical=base.exact&&base.coherent&&!base.stale_effects&&!base.stale_submits&&
    !base.stale_verified&&base.stop==='finish'&&final?.name==='finish';
  const finished=physical&&effects.some(e=>e.ms>clip?.ms);
  const muted=overlapping&&!on&&observed>=1000;
  const success=Boolean(base.media&&base.seen&&clip?.playing&&finished&&
    (row.task==='interrupt'?muted:!clear));
  return {task:row.task,index:row.index,media:base.media,all_clips:base.seen,goals:base.goals,
    first_packet_ms:base.first_audio_ms,first_write_ms:base.first_write_ms,
    second_input:!!clip,playing_at_injection:!!clip?.playing,active_clear:!!clear?.active,
    block_ms:base.block1_ms,sink_stop_ms:overlapping?Math.round(off.ms-at):null,
    restarted_ms:on?Math.round(on.ms-at):null,
    observation_ms:observed>=0?Math.round(observed):null,muted,
    held_during_speech:all('held').length,unresolved:all('intent').filter(x=>x.intent==='hold').length,
    writes:base.writes,stale_saves:base.stale_effects,exact:base.exact,finished,success,stop:base.stop};
}
if(require.main===module){
  const keys=new Set();
  for(const line of fs.readFileSync(process.argv[2],'utf8').trim().split('\n')){
    const r=measure(JSON.parse(line));
    const key=r.task+r.index;
    if(keys.has(key))throw Error('Duplicate trial');
    if(!keys.size)console.log(Object.keys(r).join(','));
    keys.add(key);
    console.log(Object.values(r).join(','));
  }
}
module.exports={measure};
