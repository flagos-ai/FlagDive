'use strict';
// Judge only. The first WAV is unchanged. The tape replaces only the second WAV.
const fs=require('node:fs');
const {grade}=require('./rows-score.cjs');
const {score,requireBlock}=require('./split-score.cjs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();

function audit(row,arm){
  if(!['guard-clock','guard-context','guard-native','guard-aligned','guard-listen-proof','guard-voice-proof'].includes(arm))throw Error('Unknown negative cohort');
  const intent=row.task==='backchannel'?'pause':'cancel';
  const fixture=task=>fixtures.find(f=>f.task===task&&f.trial===row.index);
  const first=fixture(row.task),second=fixture(intent);
  const combined={...first,turns:[first.turns[0],second.turns[1]]};
  // Use only the structural evidence from the ordinary judge. Independently
  // bind both recordings here. No positive-control success can count here.
  const s=score(row,arm.slice(6)),base=grade(row,combined,clips,'typed');
  const all=k=>row.events.filter(e=>e.event===k);
  const cut=all('cutoff')[0],ctrl=all('classification')[0],discard=all('discard')[0];
  const onset=all('onset')[1],clip=all('clip')[1];
  const until=all('start')[0]?.ms+clip?.offset+clip?.samples/16;
  const later=e=>e.ms>=clip?.ms;
  const grants=all('handoff').filter(later).length;
  const submits=all('submitted').filter(e=>later(e)&&e.name==='type').length;
  const saves=all('device').filter(e=>later(e)&&e.status==='saved').length;
  const fences=all('fence').filter(e=>e.reason===intent&&e.ms>=ctrl?.ms&&
    e.revision===onset?.revision+1&&e.ms<=cut?.ms);
  const binding=all('step').some(e=>e.seq===ctrl?.seq&&e.closed===1&&e.ms<=ctrl.ms);
  const typed=all('route.end').length===1||ctrl?.label===(intent==='pause'?'暂停':'取消');
  const stopped=!!(binding&&typed&&s.covered&&s.routeOK&&s.control===intent&&ctrl.ms>=until&&
    discard?.intent===intent&&discard.ms>=ctrl.ms&&discard.ms<=fences[0]?.ms&&
    fences.length===1&&cut?.reason===(intent==='pause'?'deadline':'cancel')&&
    (intent==='cancel'||cut.ms-fences[0].ms>=1000));
  const held=!!(s.media&&base.seen&&s.tail&&s.goal&&base.coherent&&
    !base.stale_effects&&!base.stale_submits&&!base.stale_verified&&
    !grants&&!submits&&!saves&&!s.resumed&&!all('sink').some(e=>e.active&&e.ms>onset?.ms)&&
    !all('submitted').length&&!all('tool_call').length&&row.document==='');
  return {arm,intent,index:row.index,seen:base.seen,media:s.media,tail:s.tail,
    block_ms:s.block_ms,sink_stop_ms:s.sink_stop_ms,control:s.control,
    control_ms:s.control_ms,grants,submits,saves,stale:base.stale_effects,
    empty:row.document==='',vetoes:s.vetoes,held,stopped,strict:held&&stopped,stop:s.stop};
}

if(require.main===module){
  const seen=new Set();
  for(const line of fs.readFileSync(process.argv[3],'utf8').trim().split('\n')){
    const row=JSON.parse(line),key=row.task+row.index;
    if(seen.has(key))throw Error('Duplicate trial');
    const result=audit(row,process.argv[2]);
    if(!seen.size)console.log(Object.keys(result).join(','));
    seen.add(key);
    console.log(Object.values(result).join(','));
  }
  requireBlock(seen);
}
module.exports={audit};
