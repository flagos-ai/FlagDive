'use strict';
// Independent read-only judge. References and the injection schedule are
// private to this process. A correct document is insufficient by itself.
const fs=require('node:fs');
const {grade}=require('./rows-score.cjs');
const {hash}=require('./row-device.cjs');
const {alignedEndpoint}=require('./split-score.cjs');
const {verify}=require('./route-proof.cjs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();
const dt=(a,b)=>Number.isFinite(a-b)?Math.round(a-b):null;
function score(row,arm){
  if(!/^saved-(serial|parallel|lead|late|stop)$/.test(arm))throw Error('Bad arm');
  const cancel=arm==='saved-stop',late=arm==='saved-late',serial=arm==='saved-serial';
  const prefix=late?3:1;
  const all=k=>row.events.filter(e=>e.event===k);
  const one=k=>all(k).length===1?all(k)[0]:null;
  const fixture=t=>fixtures.find(f=>f.task===t&&f.trial===row.index);
  const f=fixture(late?'interrupt':'backchannel');
  const [,pause,resume]=fixture('pause').turns;
  const base=grade(row,{...f,turns:[f.turns[0],pause,cancel?fixture('cancel').turns[1]:resume]},clips,'typed');
  const start=one('start'),end=one('cutoff'),done=one('done');
  if(!start||start.afterSave!==(serial?'serial':arm==='saved-lead'?'lead':'parallel')||start.opening!=='literal'||
      !['allowResume','repair','amend','serial','checkpoint','initialOnly','parallel','aligned','drain',
        'indexed','positions','recover','feedback','route','browserClock','typed','split'].every(k=>start[k])||
      start.goal_sha!=='dbe436926ba8a50a08a9579abbc98315138c43b2fbf095b6826389845a558a43')
    throw Error('Unbound profile');
  const waves=all('clip'),last=i=>start.ms+waves[i]?.offset+waves[i]?.samples/16;
  const steps=all('step'),on=all('onset'),held=all('held.audio'),q=all('quiet');
  const begin=all('route.start'),routes=all('route.end'),c=all('classification'),d=all('discard');
  const barriers=reason=>all('fence').filter(e=>e.reason===reason);
  const blocks=barriers('speech'),pauseFence=barriers('pause');
  const grants=all('handoff'),initial=one('candidate');
  const submits=all('submitted'),saves=all('verified').filter(e=>e.status==='saved');
  const visuals=all('vision'),final=all('verified').at(-1);
  const want=n=>f.judge.rows.slice(0,n).join('\n');
  const controls=(i,intent,rev)=>{
    const r=routes[i],v=c[i],b=blocks[i],a=held[i],u=on[i+1];
    const proof=steps.filter(x=>x.seq===r?.seq&&x.closed===1);
    return !!(r&&v&&b&&begin[i]&&d[i]&&alignedEndpoint(a,q[i],u)&&
      a.turn===i+2&&u.turn===a.turn&&[b,r,u,q[i],begin[i]].every(e=>e.revision===rev)&&
      waves[i+1].ms<=b.ms&&b.ms<=a.ms&&a.ms<=u.ms&&u.ms<=last(i+1)&&
      q[i].ms>=u.ms&&q[i].seq<=r.seq&&proof.length===1&&proof[0].ms>=q[i].ms&&
      proof[0].ms<=begin[i].ms&&begin[i].ms<=r.ms&&r.ms<=v.ms&&v.ms>=last(i+1)&&
      begin[i].seq===r.seq&&r.seq===v.seq&&r.id&&r.supported&&r.proposed===intent&&
      r.intent===intent&&v.intent===intent&&d[i].intent===intent&&d[i].epoch>a.epoch&&d[i].ms>=v.ms&&
      verify(v.label,{intent,voice:r.voice,work:r.work},true)===intent);
  };
  const issued=!!(initial&&grants[0]?.goal===initial.goal&&grants[0].ms>=Math.max(last(0),initial.ms)&&
    grants[0].revision===0&&grants[0].turn===1&&grants[0].seq>=initial.seq);
  const paused=!!(issued&&saves[prefix-1]?.ms<=waves[1]?.ms&&controls(0,'pause',1)&&
    pauseFence.length===1&&pauseFence[0].ms>=d[0].ms&&pauseFence[0].revision===2);
  const changed=!!(paused&&waves[2]?.ms>=pauseFence[0].ms+1190&&
    controls(1,cancel?'cancel':'carry',3)&&routes[1].id!==routes[0].id);
  const resumed=!!(changed&&!cancel&&!routes[1].voice&&routes[1].work===c[1].label&&
    grants.length===2&&grants[1].goal===initial.goal&&grants[1].turn===3&&grants[1].revision===3&&
    grants[1].seq>=c[1].seq&&grants[1].ms>=d[1].ms);
  const outside=submits.filter(e=>!(e.revision===0&&issued&&e.ms<waves[1]?.ms||
    e.revision===3&&resumed&&e.ms>=grants[1].ms)).length;
  const pre=one('proposal.start'),joined=one('proposal.join'),miss=one('proposal.changed');
  const checks=all('rechecked'),current=checks.find(e=>e.phase==='commit'),draft=checks.find(e=>e.phase==='preview');
  const next=visuals.find(e=>e.revision===3);
  const bound=e=>e?.revision===3&&e.hash===hash(want(prefix))&&e.count===prefix;
  const prepared=!!(pre&&bound(draft)&&pre.revision===3&&pre.frame>draft.frame&&
    draft.ms>=begin[1]?.ms&&draft.ms<=pre.ms&&pre.ms<=routes[1]?.ms);
  const restored=!!(resumed&&bound(current)&&current.ms>=grants[1].ms&&next?.ms>=current.ms&&
    next.frame>current.frame&&submits[prefix]?.frame>=next.frame&&submits[prefix]?.ms>=next.ms&&
    checks.length===(pre?2:1)&&(!pre||prepared&&!serial)&&
    (pre?!!joined!==!!miss:!joined&&!miss)&&(!joined||joined.ms>=next.ms&&joined.ms<=submits[prefix].ms));
  const expected=cancel?prefix:f.judge.rows.length;
  const exact=row.document===want(expected)&&saves.length===expected&&saves.every((e,i)=>
    e.count===i+1&&e.hash===hash(want(i+1))&&e.revision===(i<prefix?0:3));
  const closed=cancel?changed&&grants.length===1&&end?.reason==='cancel'&&end.ms>=d[1].ms&&
    barriers('cancel').length===1&&!checks.length&&!pre&&!joined&&!miss&&!all('tool_call').some(e=>e.ms>=waves[1].ms):
    restored&&final?.name==='finish'&&final.status==='observed'&&final.hash===hash(want(expected))&&end?.reason==='finish';
  const onset=start.ms+on[0]?.onset;
  const off=all('sink').find(e=>e.ms>=held[0]?.ms&&!e.active);
  const silent=!all('sink').some(e=>e.ms>=held[0]?.ms&&e.active);
  const stopped=!!(held[0]?.active&&off?.held&&off.epoch===held[0].epoch&&
    off.pending===held[0].pending&&off.ms<=last(1));
  const shape=[held,q,c,routes,begin,d,blocks].every(g=>g.length===2)&&on.length===3&&
    steps.every((e,i)=>e.seq===i&&(!e.tail||[1,2].includes(e.tail)&&e.tail_ms>0&&
      e.closed===1&&q.some(x=>x.seq===e.seq)));
  const strict=!!(shape&&silent&&(!held[0].active||stopped)&&base.media&&base.coherent&&base.seen&&
    exact&&closed&&submits.length===expected+Number(!cancel)&&!outside&&
    !base.stale_effects&&!base.stale_verified&&!base.stale_submits);
  return {arm,index:row.index,strict,first:strict&&!base.retries,seen:base.seen,media:base.media,
    coherent:base.coherent,exact,paused,resumed,restored,prepared,joined:!!joined,miss:!!miss,pixels:miss?.pixels,
    votes:c.map(e=>e.intent).join('/'),offered:waves.length,active:!!held[0]?.active,silent,
    writes:saves.length,outside,stale:base.stale_effects,stale_submits:base.stale_submits,
    stale_reads:base.stale_verified,false_finish:!!(all('submitted').some(e=>e.name==='finish')&&(cancel||!exact)),
    retries:base.retries,stop:base.stop,sent:done?.sent,accepted:done?.accepted,received:done?.received,
    audio_onset_ms:dt(one('first.audio')?.ms,onset),sink_onset_ms:dt(all('sink').find(e=>e.active)?.ms,onset),
    save_onset_ms:dt(saves[0]?.ms,onset),first_audio_ms:base.first_audio_ms,first_save_ms:base.first_write_ms,block_ms:base.block1_ms,
    sink_ms:stopped?dt(off.ms,waves[1].ms):null,pause_ms:paused?dt(pauseFence[0].ms,last(1)):null,
    closed_ms:dt(begin[1]?.ms,last(2)),route_ms:dt(routes[1]?.ms,begin[1]?.ms),
    post_route_ms:restored?dt(submits[prefix].ms,routes[1].ms):null,
    issue_ms:restored?dt(submits[prefix].ms,last(2)):null,save_ms:restored?dt(saves[prefix]?.ms,last(2)):null,
    final_ms:strict?dt(end.ms,last(2)):null};
}
if(require.main===module){
  const rows=fs.readFileSync(process.argv[3],'utf8').trim().split('\n').map(JSON.parse);
  if(rows.map(x=>x.index).join()!=='1,2,3,4,5')throw Error('Incomplete trial');
  const out=rows.map(r=>score(r,process.argv[2]));
  console.log(Object.keys(out[0]).join(','));
  for(const r of out)console.log(Object.values(r).join(','));
}
module.exports={score};
