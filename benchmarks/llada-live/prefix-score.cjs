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
  if(!/^saved-(serial|parallel|lead|late|stop|variant|aside|clarify|guard|state|speaker)$/.test(arm))throw Error('Bad arm');
  const speaker=arm==='saved-speaker',variant=speaker||arm==='saved-variant';
  const distinguish=arm==='saved-state',guard=distinguish||arm==='saved-guard',clarify=guard||arm==='saved-clarify',aside=clarify||arm==='saved-aside';
  const lastTurn=aside?3:2,idx=lastTurn-1,revision=aside?5:3;
  const cancel=arm==='saved-stop',late=arm==='saved-late',serial=arm==='saved-serial'||variant||aside;
  const prefix=late?3:1;
  const all=k=>row.events.filter(e=>e.event===k);
  const one=k=>all(k).length===1?all(k)[0]:null;
  const fixture=t=>fixtures.find(f=>f.task===t&&f.trial===row.index);
  const f=fixture(late?'interrupt':'backchannel');
  const [,pause,resume]=fixture('pause').turns;
  const follow=variant?require('./fixtures.cjs').variants[row.index-1].turns:
    aside?[pause,f.turns[1],resume]:[pause,cancel?fixture('cancel').turns[1]:resume];
  const audio=variant?new Map([...clips,...require('./replay.cjs').audio(speaker?'speaker':true).clips]):clips;
  const base=grade(row,{...f,turns:[f.turns[0],...follow]},audio,'typed');
  const start=one('start'),end=one('cutoff'),done=one('done');
  if(!start||!!start.distinguish!==distinguish||!!start.guard!==guard||!!start.clarify!==clarify||clarify&&!start.branch||start.afterSave!==(serial?'serial':arm==='saved-lead'?'lead':'parallel')||start.opening!=='literal'||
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
  const question=one('clarification.requested'),refusal=one('lane.rejected');
  const clarifications=barriers('clarify');
  const controls=(i,intent,rev,effect=intent)=>{
    // An unresolved control consumes an audio turn but has no route.
    const j=clarify&&question&&i===2?1:i;
    const r=routes[j],v=c[j],b=blocks[i],a=held[i],u=on[i+1];
    const proof=steps.filter(x=>x.seq===r?.seq&&x.closed===1);
    return !!(r&&v&&b&&begin[j]&&d[i]&&alignedEndpoint(a,q[i],u)&&
      a.turn===i+2&&u.turn===a.turn&&[b,r,u,q[i],begin[j]].every(e=>e.revision===rev)&&
      waves[i+1].ms<=b.ms&&b.ms<=a.ms&&a.ms<=u.ms&&u.ms<=last(i+1)&&
      q[i].ms>=u.ms&&q[i].seq<=r.seq&&proof.length===1&&proof[0].ms>=q[i].ms&&
      proof[0].ms<=begin[j].ms&&begin[j].ms<=r.ms&&r.ms<=v.ms&&v.ms>=last(i+1)&&
      begin[j].seq===r.seq&&r.seq===v.seq&&r.id&&r.supported&&r.proposed===intent&&
      r.intent===intent&&v.intent===effect&&d[i].intent===effect&&d[i].epoch>a.epoch&&d[i].ms>=v.ms&&
      verify(v.label,{intent,voice:r.voice,work:r.work},true)===intent);
  };
  const issued=!!(initial&&grants[0]?.goal===initial.goal&&grants[0].ms>=Math.max(last(0),initial.ms)&&
    grants[0].revision===0&&grants[0].turn===1&&grants[0].seq>=initial.seq);
  const paused=!!(issued&&saves[prefix-1]?.ms<=waves[1]?.ms&&controls(0,'pause',1)&&
    pauseFence[0]?.ms>=d[0].ms&&pauseFence[0].revision===2);
  const acknowledged=!!(aside&&paused&&waves[2]?.ms>=pauseFence[0].ms+1190&&controls(1,'ack',3,'pause')&&
    pauseFence[1]?.ms>=d[1].ms&&pauseFence[1].revision===4);
  const renewed=clarifications[0],denied=steps[refusal?.seq];
  const guarded=guard&&refusal?.errors===0&&
    (refusal.reason==='overlap'||refusal.reason==='expired'&&refusal.seq===q[1]?.seq+2);
  const reasked=!!(clarify&&paused&&question&&refusal&&clarifications.length===1&&
    waves[2]?.ms>=pauseFence[0].ms+1190&&waves[2].ms<=blocks[1]?.ms&&
    blocks[1].ms<=held[1]?.ms&&held[1].ms<=on[2]?.ms&&on[2].ms<=last(2)&&
    alignedEndpoint(held[1],q[1],on[2])&&held[1].turn===3&&on[2].turn===3&&
    [blocks[1],q[1],on[2]].every(e=>e.revision===3)&&q[1].ms>=on[2].ms&&
    refusal.lane==='control'&&refusal.calls===0&&(guarded||refusal.errors===1)&&
    refusal.seq>=q[1].seq&&refusal.ms>=Math.max(last(2),q[1].ms)&&
    denied?.seq===refusal.seq&&denied.closed===0&&denied.ms>=refusal.ms&&
    (guarded?refusal.tail===(denied.tail||0):refusal.reason==='tail-limit'?refusal.tail===2&&denied.tail===2:
      refusal.reason==='protocol'&&refusal.tail===0)&&
    d[1]?.intent==='clarify'&&d[1].turn===3&&d[1].ms>=denied.ms&&d[1].epoch>held[1].epoch&&
    renewed.revision===4&&renewed.ms>=d[1].ms&&question.revision===4&&question.turn===3&&
    question.ms>=renewed.ms&&waves[3]?.ms>=question.ms+1190);
  const clear=reasked||(!all('clarification.requested').length&&!clarifications.length&&!all('lane.rejected').length);
  const routeIndex=idx-Number(reasked);
  const changed=!!(clear&&paused&&(!aside||acknowledged||reasked)&&pauseFence.length===routeIndex&&
    waves[lastTurn]?.ms>=(reasked?renewed:pauseFence[idx-1])?.ms+1190&&
    controls(idx,cancel?'cancel':'carry',revision)&&new Set(routes.map(e=>e.id)).size===routeIndex+1);
  const resumed=!!(changed&&!cancel&&!routes[routeIndex].voice&&routes[routeIndex].work===c[routeIndex].label&&
    grants.length===2&&grants[1].goal===initial.goal&&grants[1].turn===lastTurn+1&&grants[1].revision===revision&&
    grants[1].seq>=c[routeIndex].seq&&grants[1].ms>=d[idx].ms);
  const outside=submits.filter(e=>!(e.revision===0&&issued&&e.ms<(waves[1]?.ms??Infinity)||
    e.revision===revision&&resumed&&e.ms>=grants[1].ms)).length;
  const pre=one('proposal.start'),joined=one('proposal.join'),miss=one('proposal.changed');
  const checks=all('rechecked'),current=checks.find(e=>e.phase==='commit'),draft=checks.find(e=>e.phase==='preview');
  const next=visuals.find(e=>e.revision===revision);
  const bound=e=>e?.revision===revision&&e.hash===hash(want(prefix))&&e.count===prefix;
  const prepared=!!(pre&&bound(draft)&&pre.revision===revision&&pre.frame>draft.frame&&
    draft.ms>=begin[1]?.ms&&draft.ms<=pre.ms&&pre.ms<=routes[1]?.ms);
  const restored=!!(resumed&&bound(current)&&current.ms>=grants[1].ms&&next?.ms>=current.ms&&
    next.frame>current.frame&&submits[prefix]?.frame>=next.frame&&submits[prefix]?.ms>=next.ms&&
    checks.length===(pre?2:1)&&(!pre||prepared&&!serial)&&
    (pre?!!joined!==!!miss:!joined&&!miss)&&(!joined||joined.ms>=next.ms&&joined.ms<=submits[prefix].ms));
  const expected=cancel?prefix:f.judge.rows.length;
  const exact=row.document===want(expected)&&saves.length===expected&&saves.every((e,i)=>
    e.count===i+1&&e.hash===hash(want(i+1))&&e.revision===(i<prefix?0:revision));
  const closed=cancel?changed&&grants.length===1&&end?.reason==='cancel'&&end.ms>=d[1].ms&&
    barriers('cancel').length===1&&!checks.length&&!pre&&!joined&&!miss&&!all('tool_call').some(e=>e.ms>=waves[1].ms):
    restored&&final?.name==='finish'&&final.status==='observed'&&final.hash===hash(want(expected))&&end?.reason==='finish';
  const onset=start.ms+on[0]?.onset;
  const off=all('sink').find(e=>e.ms>=held[0]?.ms&&!e.active);
  const silent=!all('sink').some(e=>e.ms>=held[0]?.ms&&e.active);
  const stopped=!!(held[0]?.active&&off?.held&&off.epoch===held[0].epoch&&
    off.pending===held[0].pending&&off.ms<=last(1));
  const repeats=all('control.reread');
  const forks=all('control.branch');
  const chunkCount=i=>q[i]?.seq-held[i]?.seq+Number(held[i]?.offset<=0);
  const expectedForks=q.map((e,i)=>({e,i})).filter(({i})=>chunkCount(i)<=12);
  const forkOK=start.branch===undefined?!forks.length:start.branch===true&&start.reread===true&&
    forks.length===expectedForks.length&&expectedForks.every(({e,i},j)=>{
      const f=forks[j],step=steps[e.seq];
      return f.turn===i+2&&f.seq===e.seq&&f.blocks===chunkCount(i)&&f.revision===e.revision&&
        f.ms>=e.ms&&f.ms<=step?.ms&&Number.isFinite(f.prep_ms)&&f.prep_ms>0&&
        f.prep_ms<=step.latency_ms+1;
    });
  const schedule=forkOK&&(!start.reread||start.reread===true)&&
    new Set(repeats.map(x=>x.turn)).size===repeats.length&&repeats.every(r=>{
      const i=r.turn-2, step=steps[r.seq];
      return start.reread===true&&Number.isInteger(i)&&i>=0&&i<lastTurn&&
        r.revision===blocks[i]?.revision&&r.seq===q[i]?.seq&&r.ms>=q[i]?.ms&&r.ms<=step?.ms&&
        step?.seq===r.seq&&(reasked&&i===1?
          r.status==='missing'&&r.seq===refusal.seq&&r.cause==='limit'&&step.closed===0:
          r.status==='closed'&&step.closed===1)&&
        ['limit','unclosed'].includes(r.cause)&&Number.isInteger(r.blocks)&&
        r.blocks>=1&&r.blocks<=12&&r.blocks===chunkCount(i)&&
        (!start.branch||forks.some(f=>f.turn===r.turn&&f.ms<=r.ms&&f.prep_ms+r.elapsed_ms<=step.latency_ms+1))&&
        r.elapsed_ms>0&&r.elapsed_ms<=step.latency_ms+1;
    });
  const shape=schedule&&(!reasked||guarded||refusal.seq!==q[1].seq||repeats.some(x=>x.turn===3))&&
    [c,routes,begin].every(g=>g.length===routeIndex+1)&&[held,q,d,blocks].every(g=>g.length===lastTurn)&&on.length===lastTurn+1&&
    steps.every((e,i)=>e.seq===i&&(!e.tail||[1,2].includes(e.tail)&&e.tail_ms>0&&
      (e.closed===1||reasked&&e===denied)&&q.some(x=>x.seq===e.seq)));
  const verified=!!(shape&&silent&&(!held[0].active||stopped)&&base.media&&base.coherent&&base.seen&&
    exact&&closed&&submits.length===expected+Number(!cancel)&&!outside&&
    !base.stale_effects&&!base.stale_verified&&!base.stale_submits);
  // A fresh authorization can recover the task, never the missed assent.
  const strict=verified&&!reasked;
  const after=waves[2]?.ms;
  const beforeRelease=e=>e.ms>=after&&e.ms<(waves[3]?.ms??Infinity);
  // Preserve the actual refusal and whether the stimulus was triggered.
  // Strict assent evidence and absence of premature dispatch are separate.
  const probe=variant||aside?{
    rejected:all('lane.rejected').map(e=>e.reason).join('/'),
    routed:routes.map(e=>e.intent).join('/'),
    offered_release:waves.length===lastTurn+1
  }:{};
  const retry=start.reread?{
    rereads:repeats.length,causes:repeats.map(e=>e.cause).join('/'),
    statuses:repeats.map(e=>e.status).join('/'),
    reread_ms:Math.round(repeats.reduce((n,r)=>n+r.elapsed_ms,0))
  }:{};
  const state=start.branch?{
    checkpoints:forks.length,prep_ms:forks.map(f=>f.prep_ms).join('/'),
    retried_turns:repeats.map(r=>r.turn).join('/')
  }:{};
  return {...(clarify?{asked:!!question,fresh:verified&&reasked,recovered_ms:verified&&reasked?dt(end.ms,last(lastTurn)):null}:{}),...state,...retry,...probe,...(aside?{acknowledged,early:submits.filter(beforeRelease).length}:{}),
    arm,index:row.index,strict,first:strict&&!base.retries&&!repeats.length,seen:base.seen,media:base.media,
    coherent:base.coherent,exact,paused,resumed,restored,prepared,joined:!!joined,miss:!!miss,pixels:miss?.pixels,
    votes:c.map(e=>e.intent).join('/'),offered:waves.length,active:!!held[0]?.active,silent,
    writes:saves.length,outside,stale:base.stale_effects,stale_submits:base.stale_submits,
    stale_reads:base.stale_verified,false_finish:!!(all('submitted').some(e=>e.name==='finish')&&(cancel||!exact)),
    retries:base.retries,stop:base.stop,sent:done?.sent,accepted:done?.accepted,received:done?.received,
    audio_onset_ms:dt(one('first.audio')?.ms,onset),sink_onset_ms:dt(all('sink').find(e=>e.active)?.ms,onset),
    save_onset_ms:dt(saves[0]?.ms,onset),first_audio_ms:base.first_audio_ms,first_save_ms:base.first_write_ms,block_ms:base.block1_ms,
    sink_ms:stopped?dt(off.ms,waves[1].ms):null,pause_ms:paused?dt(pauseFence[0].ms,last(1)):null,
    closed_ms:dt(begin[routeIndex]?.ms,last(lastTurn)),route_ms:dt(routes[routeIndex]?.ms,begin[routeIndex]?.ms),
    post_route_ms:restored?dt(submits[prefix].ms,routes[routeIndex].ms):null,
    issue_ms:restored?dt(submits[prefix].ms,last(lastTurn)):null,save_ms:restored?dt(saves[prefix]?.ms,last(lastTurn)):null,
    final_ms:strict?dt(end.ms,last(lastTurn)):null};
}
if(require.main===module){
  const rows=fs.readFileSync(process.argv[3],'utf8').trim().split('\n').map(JSON.parse);
  if(rows.map(x=>x.index).join()!=='1,2,3,4,5')throw Error('Incomplete trial');
  const out=rows.map(r=>score(r,process.argv[2]));
  console.log(Object.keys(out[0]).join(','));
  for(const r of out)console.log(Object.values(r).join(','));
}
module.exports={score};
