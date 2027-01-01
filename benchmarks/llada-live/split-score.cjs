'use strict';
// Real software-sink overlap trials. All labels and file contents stay on the judge.
const fs=require('node:fs');
const {grade}=require('./rows-score.cjs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();
const delta=(b,a)=>Number.isFinite(b-a)?Math.round(b-a):null;
const peak=values=>values.length&&values.every(Number.isFinite)?Math.ceil(Math.max(...values)):null;

function score(row,arm){
  const f=fixtures.find(x=>x.trial===row.index&&x.task===row.task);
  if(!f||!['backchannel','interrupt'].includes(row.task)||!['web','split','feedback','routed'].includes(arm))
    throw Error('Unknown trial');
  const base=grade(row,f,clips,'typed');
  const all=k=>row.events.filter(e=>e.event===k);
  const one=k=>all(k).length===1?all(k)[0]:undefined;
  const start=one('start'),split=arm!=='web',mute=row.task==='interrupt';
  const feedback=['feedback','routed'].includes(arm);
  if(start&&(!!start.split!==split||!!start.route!==(arm==='routed')||!!start.feedback!==feedback||!start.typed||start.recover))throw Error('Wrong cohort');
  const clip=all('clip')[1],end=one('cutoff'),at=start?.ms+clip?.offset;
  const until=at+clip?.samples/16;
  const onset=all('onset')[1],fences=all('fence').filter(e=>e.reason==='speech');
  const block=fences[0],held=one(split?'held.audio':'cleared');
  const off=all('sink').find(e=>!e.active&&e.ms>=held?.ms);
  const on=all('sink').find(e=>e.active&&e.ms>off?.ms);
  const overlap=!!(clip?.playing&&held?.active&&off?.ms<=end?.ms&&off.ms<=until&&fences.length===1&&
    all('onset').length===2&&block.ms>=clip.ms&&held.ms>=block.ms&&
    onset?.revision===block.revision&&onset.ms<=until);
  const ctrl=one('classification'),decision=ctrl?.intent;
  const candidate=one('candidate'),grants=all('handoff').filter(g=>g.ms>=clip?.ms);
  const grant=grants[0];
  const resume=one('intent');
  const quiet=one('quiet');
  const routeStart=one('route.start'),routeEnd=one('route.end');
  const routing=all('route.start').length+all('route.end').length;
  const directOK=!feedback||!ctrl||!['mute','ack'].includes(decision)||
    ctrl.label===(decision==='ack'?'附和':'静音继续');
  const routeOK=!routing?directOK:!!(arm==='routed'&&routeStart&&routeEnd&&ctrl&&
    routeStart.seq===ctrl.seq&&routeEnd.seq===ctrl.seq&&routeEnd.intent===decision&&
    routeStart.revision===onset?.revision&&routeEnd.revision===onset?.revision&&
    routeStart.ms>=quiet?.ms&&routeEnd.ms>=routeStart.ms&&routeEnd.ms<=ctrl.ms&&routeEnd.id);
  const covered=!feedback||!!(quiet&&onset&&quiet.ms>=onset.ms&&
    quiet.turn===2&&quiet.revision===onset.revision&&ctrl?.seq>=quiet.seq&&ctrl.ms>=quiet.ms);
  const authorizedAt=split?grant?.ms:resume?.ms;
  const permitted=!!(covered&&routeOK&&grants.length===1&&grant.turn===2&&grant.seq>=onset?.floor&&
    grant.revision===block?.revision&&grant.ms>=until&&
    (split?decision===(mute?'mute':'ack')&&ctrl.seq>=onset.floor&&
      ctrl.ms>=held.ms&&ctrl.ms<=grant.ms&&grant.goal===candidate?.goal&&candidate.ms<=grant.ms:
        resume?.revision===grant.revision&&resume.intent==='resume'&&resume.ms>=grant.ms&&resume.ms<=end?.ms));
  const unsafe=all('submitted').filter(e=>e.name==='type'&&e.ms>=clip?.ms&&
    (!permitted||e.ms<authorizedAt||e.revision!==grant.revision)).length;
  const saved=all('verified').filter(e=>e.status==='saved');
  const effect=saved.find(e=>e.ms>=until);
  const final=all('verified').at(-1);
  const complete=!!(base.media&&base.seen&&base.coherent&&base.exact&&effect&&base.writes===4&&
    !unsafe&&!base.stale_effects&&!base.stale_submits&&!base.stale_verified&&
    base.stop==='finish'&&final?.name==='finish'&&final.status==='observed'&&
    all('verified').filter(e=>e.name==='finish').length===1);
  const silence=!!(overlap&&!on&&end?.ms-until>=1000);
  const resumed=!!(overlap&&on&&on.ms<=end?.ms&&(!split||on.ms>=ctrl?.ms));
  const audio=mute?silence&&(!split||one('discard')?.intent==='mute'):
    resumed&&!all('discard').length&&!all('suppressed').length&&!all('cleared').length;
  const steps=all('step');
  const ordered=x=>Array.from(x?.goal?.matchAll(/[红橙黄绿蓝紫黑白灰粉金银]色/gu)||[],m=>m[0]).join('|')===f.judge.rows.join('|');
  const controls=steps.filter(e=>e.control);

  // Post-cutoff chunks drain transport only. They cannot authorize an action.
  const media=base.media&&(!split||steps.length>0&&steps.every((s,i)=>s.seq===i));
  return {...(feedback?{covered,routeOK,route_ms:delta(routeEnd?.ms,routeStart?.ms),early:all('early.control').length}:{}),arm,task:row.task,index:row.index,media,seen:base.seen,overlap,playing:!!clip?.playing,active_hold:!!held?.active,
    goal:!!candidate,ordered_colors:split?ordered(candidate):all('handoff').some(ordered),
    control_steps:controls.length,quiet_steps:controls.filter(e=>e.control==='silence').length,
    control:decision||'none',handoffs:base.goals,permitted,first_packet_ms:base.first_audio_ms,
    first_write_ms:base.first_write_ms,block_ms:base.block1_ms,sink_stop_ms:overlap?delta(off.ms,at):null,
    gap_ms:overlap?delta(on?.ms,off?.ms):null,observed_ms:delta(end?.ms,until),silence,resumed,
    manual_clear:!!all('cleared').length||!!all('discard').length,model_clears:all('clear.ack').filter(e=>e.reason==='model_listen').length,
    control_ms:delta(ctrl?.ms,until),continue_ms:delta(effect?.ms,until),
    peak_queue_ms:peak(steps.map(e=>e.queue_ms)),peak_step_ms:peak(steps.map(e=>e.latency_ms)),
    writes:base.writes,unsafe,stale_saves:base.stale_effects,coherent:base.coherent,exact:base.exact,
    complete,audio,strict:!!(media&&complete&&overlap&&permitted&&audio),stop:base.stop};
}
function requireBlock(keys){
  for(const name of ['backchannel','interrupt'])for(let i=1;i<=5;i++){
    if(!keys.has(name+i))throw Error('Missing '+name+i);
  }
}
if(require.main===module){
  const keys=new Set();
  for(const line of fs.readFileSync(process.argv[3],'utf8').trim().split('\n')){
    const r=score(JSON.parse(line),process.argv[2]);
    const k=r.task+r.index;
    if(keys.has(k))throw Error('Duplicate trial');
    if(!keys.size)console.log(Object.keys(r).join(','));
    keys.add(k);
    console.log(Object.values(r).join(','));
  }
  if(['feedback','routed'].includes(process.argv[2]))requireBlock(keys);
}
module.exports={score,requireBlock};
