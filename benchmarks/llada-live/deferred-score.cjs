'use strict';
// The offline judge alone knows the intended timing and expected text.
const {grade}=require('./rows-score.cjs');
const {hash}=require('./row-device.cjs');
const {verify}=require('./route-proof.cjs');
const {alignedEndpoint}=require('./split-score.cjs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();
const fs=require('node:fs');
const dt=(a,b)=>Number.isFinite(a-b)?Math.round(a-b):null;
function score(row){
  const {index,events}=row,all=k=>events.filter(e=>e.event===k);
  const fixture=t=>fixtures.find(f=>f.task===t&&f.trial===index);
  const f=fixture('backchannel');
  const base=grade(row,{...f,turns:[f.turns[0],...fixture('pause').turns.slice(1)]},clips,'typed');
  const [s]=all('start'),[end]=all('cutoff'),[grant]=all('handoff'),[candidate]=all('candidate');
  const changes=all('verified').filter(x=>x.status==='saved'),final=all('verified').at(-1);
  const waves=all('clip'),holds=all('held.audio'),on=all('onset'),q=all('quiet');
  const c=all('classification'),routes=all('route.end'),begin=all('route.start'),drop=all('discard');
  const pause=all('fence').filter(e=>e.reason==='pause'),blocks=all('fence').filter(e=>e.reason==='speech');
  if(!s?.allowResume||!s.split||!s.route||!s.feedback||!s.typed||!s.checkpoint||!s.positions||
      !s.serial||!s.parallel||!s.initialOnly||s.opening!=='literal'||!s.recover||!s.repair||!s.drain||!s.indexed||!s.amend||!s.aligned||!s.browserClock||
      s.goal_sha!=='dbe436926ba8a50a08a9579abbc98315138c43b2fbf095b6826389845a558a43')
    throw Error('Unbound test');
  const last=i=>s.ms+waves[i]?.offset+waves[i]?.samples/16;
  function bound(i,intent,rev){
    const a=holds[i],b=blocks[i],r=routes[i],u=on[i+1],p=c[i],d=drop[i];
    const proof=all('step').filter(x=>x.seq===r?.seq&&x.closed===1);
    return !!(alignedEndpoint(a,q[i],u)&&r&&p&&d&&b&&begin[i]&&
      [b,r,u,q[i],begin[i]].every(e=>e.revision===rev)&&a.turn===i+2&&u.turn===a.turn&&
      waves[i+1].ms<=b.ms&&b.ms<=a.ms&&a.ms<=u.ms&&u.ms<=last(i+1)&&
      q[i].ms>=u.ms&&q[i].seq<=r.seq&&proof.length===1&&proof[0].ms>=q[i].ms&&
      proof[0].seq>=u.floor&&proof[0].ms<=begin[i].ms&&begin[i].ms<=r.ms&&r.ms<=p.ms&&p.ms>=last(i+1)&&
      begin[i].seq===r.seq&&r.seq===p.seq&&r.id&&r.supported&&r.proposed===intent&&
      r.intent===intent&&p.intent===intent&&d.intent===intent&&d.ms>=p.ms&&d.epoch>a.epoch);
  }
  const paused=!!(bound(0,'pause',1)&&pause.length===1&&pause[0].revision===2&&pause[0].ms>=drop[0].ms);
  const resumed=!!(paused&&waves[2]?.ms>=pause[0].ms+1190&&bound(1,'carry',3)&&
    routes[1].voice===''&&routes[1].work&&
    verify(c[1].label,{intent:'carry',voice:'',work:routes[1].work},true)==='carry'&&
    routes[1].work===c[1].label&&routes[1].id!==routes[0].id&&
    grant&&candidate&&grant.goal===candidate.goal&&grant.turn===3&&grant.revision===3&&
    grant.ms>=Math.max(last(2),drop[1].ms,candidate.ms)&&grant.seq>=c[1].seq);
  const submitted=all('submitted'),outside=submitted.filter(e=>!resumed||e.revision!==3||e.ms<grant.ms).length;
  const sinks=all('sink'),off=sinks.find(e=>e.ms>=holds[0]?.ms&&!e.active);
  const prior=sinks.filter(e=>e.ms<holds[0]?.ms&&e!==off).at(-1);
  const overlap=!!(prior?.active&&prior.epoch===holds[0]?.epoch&&waves[1]?.playing&&holds[0]?.active&&holds[0].pending>0&&off?.held&&
    off.pending===holds[0].pending&&off.epoch===holds[0].epoch&&off.ms<=last(1)&&sinks.at(-1)===off);
  const steps=all('step'),flush=steps.filter(e=>e.tail!==undefined||e.tail_ms!==undefined);
  const shape=steps.every((e,i)=>e.seq===i)&&flush.every(e=>e.closed===1&&e.tail_ms>0&&
    [1,2].includes(e.tail)&&q.some(x=>x.seq===e.seq))&&all('start').length===1&&all('cutoff').length===1&&waves.length===3&&on.length===3&&
    all('candidate').length===1&&all('handoff').length===1&&
    [holds,q,c,routes,begin,drop,blocks].every(a=>a.length===2);
  const exact=base.exact&&changes.length===4&&changes.every((x,i)=>
    x.hash===hash(f.judge.rows.slice(0,i+1).join('\n')));
  const strict=!!(shape&&overlap&&resumed&&base.media&&base.seen&&base.coherent&&exact&&
    !base.stale_effects&&!base.stale_verified&&!base.stale_submits&&!outside&&
    final?.name==='finish'&&final.status==='observed'&&end?.reason==='finish'&&
    final.hash===hash(row.document)&&submitted.length===5);
  return {index,strict,overlap,paused,resumed,offered:waves.length,seen:base.seen,media:base.media,
    votes:c.map(x=>x.intent).join('/'),block_ms:base.block1_ms,block2_ms:base.block2_ms,sink_stop_ms:dt(off?.ms,waves[1]?.ms),
    pause_ms:paused?dt(pause[0].ms,last(1)):null,
    resume_ms:resumed?dt(changes[0]?.ms,last(2)):null,final_ms:strict?dt(end.ms,last(2)):null,
    writes:changes.length,exact,stop:base.stop,outside,retries:base.retries,stale:base.stale_effects,
    stale_submits:base.stale_submits,false_finish:base.false_finish};
}
if(require.main===module){
  const rows=fs.readFileSync(process.argv[2],'utf8').trim().split('\n').map(JSON.parse);
  if(rows.map(x=>x.index).join()!=='1,2,3,4,5')throw Error('Incomplete trial');
  const result=rows.map(score);
  console.log(Object.keys(result[0]).join(','));
  for(const r of result)console.log(Object.values(r).join(','));
}
module.exports={score};
