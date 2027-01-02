'use strict';
// Real software-sink overlap trials. All labels and file contents stay on the judge.
const fs=require('node:fs');
const {grade}=require('./rows-score.cjs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();
const delta=(b,a)=>Number.isFinite(b-a)?Math.round(b-a):null;
const peak=values=>values.length&&values.every(Number.isFinite)?Math.ceil(Math.max(...values)):null;

function score(row,arm){
  const play=arm==='voice-proof',repair=play||arm==='listen-proof',drain=repair||arm==='listen-drain';
  const f=fixtures.find(x=>x.trial===row.index&&x.task===row.task);
  if(!f||!['backchannel','interrupt'].includes(row.task)||!drain&&!['web','split','feedback','routed','clock','context','native','aligned'].includes(arm))
    throw Error('Unknown trial');
  const base=grade(row,f,clips,'typed');
  const all=k=>row.events.filter(e=>e.event===k);
  const one=k=>all(k).length===1?all(k)[0]:undefined;
  const start=one('start'),split=arm!=='web',mute=row.task==='interrupt';
  const aligned=drain||arm==='aligned',native=aligned||arm==='native',context=arm==='context',timed=native||context||arm==='clock',routed=timed||arm==='routed';
  const feedback=arm==='feedback'||routed;
  if(start&&(!!start.play!==play||!!start.split!==split||!!start.aligned!==aligned||!!start.native!==(native&&!aligned)||!!start.contextLane!==context||!!start.browserClock!==timed||!!start.route!==routed||!!start.feedback!==feedback||!start.typed||!!start.recover!==drain||!!start.drain!==drain||!!start.repair!==repair))throw Error('Wrong cohort');
  if(drain&&(!start?.indexed||!start.positions||!start.amend||!start.initialOnly||!start.parallel||
     !start.serial||!start.checkpoint||start.opening!=='literal'||
     start.goal_sha!=='dbe436926ba8a50a08a9579abbc98315138c43b2fbf095b6826389845a558a43'))
    throw Error('Wrong speech profile');
  const clip=all('clip')[1],end=one('cutoff'),at=start?.ms+clip?.offset;
  const until=at+clip?.samples/16;
  const onset=all('onset')[1],fences=all('fence').filter(e=>e.reason==='speech');
  const block=fences[0],held=one(split?'held.audio':'cleared');
  const off=all('sink').find(e=>!e.active&&e.ms>=held?.ms);
  const on=all('sink').find(e=>e.active&&e.ms>off?.ms);
  const overlap=!!(clip?.playing&&held?.active&&off?.ms<=end?.ms&&off.ms<=until&&fences.length===1&&
    all('onset').length===2&&block.ms>=clip.ms&&held.ms>=block.ms&&
    onset?.revision===block.revision&&onset.ms<=until);
  const firstSink=all('sink').find(e=>e.active);
  const beforeHold=all('sink').filter(e=>e.ms<=held?.ms&&e!==off).at(-1);
  const tail=!!(overlap&&beforeHold?.active&&beforeHold.epoch===held.epoch&&held.pending>0&&off.held&&off.pending===held.pending&&
    held.epoch===off.epoch&&off.ms>=held.ms);
  const ctrl=one('classification'),decision=ctrl?.intent;
  const candidate=one('candidate'),grants=all('handoff').filter(g=>g.ms>=clip?.ms);
  const grant=grants[0];
  const resume=one('intent');
  const quiet=one('quiet');
  const profile=one('control.profile');
  const expected=quiet?.seq-held?.seq+1-Number(held?.offset>0);
  if(all('control.profile').length>1||profile&&(!play||profile.turn!==2||
      profile.revision!==quiet?.revision||profile.seq!==quiet?.seq||profile.blocks!==expected||
      profile.profile!==(expected<4?'current':'whole'))||play&&ctrl&&!profile)
    throw Error('Playback cue does not match the endpoint');
  const routeStart=one('route.start'),routeEnd=one('route.end');
  const routing=all('route.start').length+all('route.end').length;
  const directOK=!feedback||!ctrl||!['mute','ack'].includes(decision)||
    ctrl.label===(decision==='ack'?'附和':'静音继续');
  const clean=s=>typeof s==='string'?s.normalize('NFKC').replace(/[\p{P}\s]/gu,''):'';
  const label=clean(ctrl?.label),speech=clean(routeEnd?.voice),work=clean(routeEnd?.work);
  const attested=all('step').filter(e=>e.seq===ctrl?.seq&&e.closed===1&&e.ms<=ctrl.ms);
  const closed=!native||!!(attested.length===1&&(!routing||attested[0].ms<=routeStart?.ms));
  const proofOK=!native||!routing||!['ack','mute'].includes(decision)||!!(routeEnd?.supported&&
    routeEnd.proposed===decision&&speech&&label.includes(speech)&&
    (decision==='ack'?speech===label&&!work:
      work&&label.includes(work)&&!speech.includes(work)&&!work.includes(speech)));
  const routeOK=!routing?directOK&&closed:!!(closed&&proofOK&&routed&&routeStart&&routeEnd&&ctrl&&
    routeStart.seq===ctrl.seq&&routeEnd.seq===ctrl.seq&&routeEnd.intent===decision&&
    routeStart.revision===onset?.revision&&routeEnd.revision===onset?.revision&&
    routeStart.ms>=quiet?.ms&&routeEnd.ms>=routeStart.ms&&routeEnd.ms<=ctrl.ms&&routeEnd.id);
  if(routeEnd?.first){
    const a=routeEnd.first;
    if(!repair||a.id===routeEnd.id||!a.id||a.intent!=='hold'||a.supported||
       !['carry','mute'].includes(a.proposed)||!['mute','hold'].includes(decision)||
       decision==='mute'&&speech+work!==label&&work+speech!==label)throw Error('Invalid evidence review');
  }
  const shifted=aligned&&alignedEndpoint(held,quiet,onset);
  const covered=!feedback||!!((!aligned||shifted)&&quiet&&onset&&quiet.ms>=onset.ms&&
    (!context||all('step').some(e=>e.seq===ctrl?.seq&&e.closed===1&&Number.isSafeInteger(e.origin)&&e.origin>=quiet.seq&&e.origin<=e.seq))&&
    quiet.turn===2&&quiet.revision===onset.revision&&ctrl?.seq>=quiet.seq&&ctrl.ms>=quiet.ms);
  const authorizedAt=split?grant?.ms:resume?.ms;
  const continuation=!!(native&&decision==='carry'&&routing&&routeEnd?.proposed==='carry'&&
    routeEnd.supported&&work&&label.includes(work)&&!speech&&one('discard')?.intent==='carry'&&
    one('discard').ms>=ctrl.ms&&one('discard').ms<=grant?.ms);
  const bound=!!(covered&&routeOK&&grants.length===1&&grant.turn===2&&grant.seq>=onset?.floor&&
    grant.revision===block?.revision&&grant.ms>=until&&
    (split?ctrl?.seq>=onset.floor&&
      ctrl.ms>=held.ms&&ctrl.ms<=grant.ms&&grant.goal===candidate?.goal&&candidate.ms<=grant.ms:
        resume?.revision===grant.revision&&resume.intent==='resume'&&resume.ms>=grant.ms&&resume.ms<=end?.ms));
  const permitted=bound&&(!split||decision===(mute?'mute':'ack'));
  const carry=!!(mute&&continuation&&bound);
  const unsafe=all('submitted').filter(e=>e.name==='type'&&e.ms>=clip?.ms&&
    (!permitted||e.ms<authorizedAt||e.revision!==grant.revision)).length;
  const saved=all('verified').filter(e=>e.status==='saved');
  const effect=saved.find(e=>e.ms>=until);
  const final=all('verified').at(-1);
  const outside=all('submitted').filter(e=>e.name==='type'&&e.ms>=clip?.ms&&
    (!(permitted||carry)||e.ms<authorizedAt||e.revision!==grant.revision)).length;
  const fileOK=!!(base.media&&base.seen&&base.coherent&&base.exact&&effect&&base.writes===4&&
    !outside&&!base.stale_effects&&!base.stale_submits&&!base.stale_verified&&
    base.stop==='finish'&&final?.name==='finish'&&final.status==='observed'&&
    all('verified').filter(e=>e.name==='finish').length===1);
  const complete=fileOK&&!unsafe;
  const silence=!!(overlap&&!on&&end?.ms-until>=1000);
  const resumed=!!(overlap&&on&&on.ms<=end?.ms&&(!split||on.ms>=ctrl?.ms));
  const audio=mute?silence&&(!split||one('discard')?.intent==='mute'):
    resumed&&!all('discard').length&&!all('suppressed').length&&!all('cleared').length;
  const steps=all('step');
  const ordered=x=>Array.from(x?.goal?.matchAll(/[红橙黄绿蓝紫黑白灰粉金银]色/gu)||[],m=>m[0]).join('|')===f.judge.rows.join('|');
  const controls=steps.filter(e=>e.control);

  // Post-cutoff chunks drain transport only. They cannot authorize an action.
  const media=base.media&&(!split||steps.length>0&&steps.every((s,i)=>s.seq===i));
  const strict=!!(media&&complete&&overlap&&permitted&&audio);
  const evidence=timed?{
    tail,queued_ms:Number.isFinite(held?.pending)?held.pending/24:null,
    playout_ms:delta(firstSink?.ms,one('first.audio')?.ms),sink_edges:all('sink').length,
    confirmed:strict&&tail&&(!mute||one('discard')?.epoch>held.epoch),
    same_epoch_resume:!!(resumed&&tail&&on.epoch===held.epoch),
    vetoes:all('veto').length,
    first_sink_ms:delta(firstSink?.ms,start?.ms+all('clip')[0]?.offset+all('clip')[0]?.samples/16)
  }:{};
  const route=feedback?{covered,routeOK,route_ms:delta(routeEnd?.ms,routeStart?.ms),early:all('early.control').length}:{};
  const flush=steps.filter(e=>e.tail!==undefined||e.tail_ms!==undefined);
  if(flush.length&&(!drain||flush.length!==1||flush[0].seq!==quiet?.seq||
    ![1,2].includes(flush[0].tail)||!(flush[0].tail_ms>0)||flush[0].closed!==1))throw Error('Bad flush');
  return {...(play?{profile:profile?.profile,blocks:profile?.blocks}:{}),...(repair?{reviewed:!!routeEnd?.first,previous:routeEnd?.first?.proposed}:{}),...(drain?{flushed:flush[0]?.tail??0,retries:base.retries,false_finish:base.false_finish,
    stale_submits:base.stale_submits,stale_reads:base.stale_verified}:{}),...evidence,...route,...(aligned?{shifted,delay_ms:((6400-held?.offset)%6400)/16}:{}),...(native?{proposal:routeEnd?.proposed,proofOK,carry,
    outside,workOnly:!!(media&&carry&&tail&&fileOK&&silence&&one('discard').epoch>held.epoch)}:{}),arm,task:row.task,index:row.index,media,seen:base.seen,overlap,playing:!!clip?.playing,active_hold:!!held?.active,
    goal:!!candidate,ordered_colors:split?ordered(candidate):all('handoff').some(ordered),
    control_steps:controls.length,quiet_steps:controls.filter(e=>e.control==='silence').length,
    control:decision||'none',handoffs:base.goals,permitted,first_packet_ms:base.first_audio_ms,
    first_write_ms:base.first_write_ms,block_ms:base.block1_ms,sink_stop_ms:overlap?delta(off.ms,at):null,
    gap_ms:overlap?delta(on?.ms,off?.ms):null,observed_ms:delta(end?.ms,until),silence,resumed,
    manual_clear:!!all('cleared').length||!!all('discard').length,model_clears:all('clear.ack').filter(e=>e.reason==='model_listen').length,
    control_ms:delta(ctrl?.ms,until),continue_ms:delta(effect?.ms,until),
    peak_queue_ms:peak(steps.map(e=>e.queue_ms)),peak_step_ms:peak(steps.map(e=>e.latency_ms)),
    writes:base.writes,unsafe,stale_saves:base.stale_effects,coherent:base.coherent,exact:base.exact,
    complete,audio,strict,stop:base.stop};
}
function alignedEndpoint(held,quiet,onset){
  if(!held||!quiet||!onset||held.seq!==onset.floor||held.onset!==onset.onset||
    held.offset!==(onset.onset-400*held.seq)*16||held.offset< -320||held.offset>=6400||
    held.offset%320||!Number.isSafeInteger(quiet.offset)||quiet.offset%320||
    quiet.offset<0||quiet.offset>=6400||!Number.isSafeInteger(quiet.source)||quiet.source<held.seq)return false;
  const lag=(6400-held.offset)%6400;
  return quiet.seq===quiet.source+Math.floor((lag+quiet.offset)/6400);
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
  if(['feedback','routed','clock','context','native','aligned','listen-drain','listen-proof','voice-proof'].includes(process.argv[2]))requireBlock(keys);
}
module.exports={score,requireBlock,alignedEndpoint};
