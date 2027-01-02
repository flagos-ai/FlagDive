'use strict';
// Standalone judge. Reference content and all task keys stay outside the lab actor.
const fs=require('node:fs');
const {grade,ledger}=require('./rows-score.cjs');
const {hash}=require('./row-device.cjs');
const {alignedEndpoint}=require('./split-score.cjs');
const {fixtures}=require('./fixtures.cjs');
const {clips}=require('./replay.cjs').audio();
const dt=(a,b)=>Number.isFinite(a-b)?Math.round(a-b):null;
const openingHashes={
  "stock": "72a9bd878b850285e9b851066d33cb8b2ffe4d08bff6971f151ba85851cda5ee",
  "literal": "dbe436926ba8a50a08a9579abbc98315138c43b2fbf095b6826389845a558a43",
  "quote": "d28a34bbdcac62d3b1e55fc80157e87154ed5b9b1ba99746f42034751ff500d3"
};
function expected(index,cancel,other=false){
  const fixture=task=>fixtures.find(x=>x.task===task&&x.trial===index);
  const open=fixture(other?'interrupt':'backchannel');
  const rev=fixtures.find(x=>x.task==='revise'&&x.trial===(other?6-index:index));
  const turns=[open.turns[0],rev.turns[1],cancel?fixture('cancel').turns[1]:rev.turns[2]];
  const state=open.judge.rows.slice();
  state[0]=rev.judge.rows[0];
  const stages=[1,2,3].map(n=>state.slice(0,n));
  if(cancel)state.pop();
  else{
    state[2]=rev.judge.rows[2];
    stages.push(state.slice(0,3),state.slice());
  }
  return {...open,turns,judge:{rows:state},stages};
}
function score(row,arm){
  const {events:events,index}=row;
  const variant=/^duet-(stock|literal|quote|positions|indexed|warm|drain)(?:-stop|-other)?$/.exec(arm)?.[1];
  const drain=variant==='drain', indexed=drain||variant==='warm'||variant==='indexed';
  const positions=indexed||variant==='positions',opening=positions?'literal':variant;
  const other=arm.endsWith('-other');
  const initialOnly=!!opening||arm.startsWith('duet-initial')||arm.startsWith('duet-fresh');
  const cancel=arm.endsWith('-stop'),parallel=initialOnly||arm.startsWith('duet-fast'),amend=arm!=='duet-base';
  if(!opening&&!['duet','duet-stop','duet-base','duet-fast','duet-fast-stop','duet-initial','duet-initial-stop','duet-fresh','duet-fresh-stop'].includes(arm)||!Number.isInteger(index)||index<1||index>5)throw Error('Unexpected arm');
  const f=expected(index,cancel,other),b=grade(row,f,clips,'typed');
  const all=k=>events.filter(e=>e.event===k);
  const one=k=>all(k).length===1?all(k)[0]:undefined;
  const s=one('start'),end=one('cutoff'),goals=all('handoff'),candidate=one('candidate');
  if(!s?.split||!!s.initialOnly!==initialOnly||!!s.parallel!==parallel||!s.feedback||!s.route||!s.aligned||!s.typed||!s.browserClock||
     [s.amend,s.serial,s.checkpoint,s.recover].some(x=>x!==amend))throw Error('Bad collection profile');
  if(!!s.drain!==drain||!!s.indexed!==indexed||!!s.positions!==positions||(s.opening||undefined)!==opening||opening&&s.goal_sha!==openingHashes[opening])throw Error('Opening drift');
  const {changes,commits,finished,reads}=ledger(events,s,end,goals);
  const waves=all('clip'),voice=all('onset'),holds=all('held.audio');
  const stop=all('fence').filter(x=>x.reason==='speech');
  const last=i=>s.ms+waves[i]?.offset+waves[i]?.samples/16;
  const edge=holds[0],off=all('sink').find(x=>!x.active&&x.ms>=edge?.ms);
  const prior=all('sink').filter(e=>e.ms<=edge?.ms&&e!==off).at(-1);
  const sinks=all('sink');
  const ordered=sinks.every((x,i)=>x.active===(i%2===0)&&(!i||x.ms>sinks[i-1].ms));
  const overlap=!!(ordered&&waves[1]?.playing&&edge?.active&&prior?.active&&edge.pending>0&&
    off?.held&&edge.pending===off.pending&&edge.epoch===off.epoch&&edge.epoch===prior.epoch&&
    off.ms<=last(1)&&sinks.at(-1)===off);
  const ctrl=all('classification'),routes=all('route.end');
  function control(i){
    const k=i-1,on=voice[i],held=holds[k],q=all('quiet')[k],r=routes[k],c=ctrl[k];
    const begin=all('route.start')[k],cut=all('discard')[k],block=stop[k];
    const intent=cancel&&i===2?'cancel':'revise';
    const proof=events.filter(x=>x.event==='step'&&x.seq===c?.seq&&x.closed===1);
    const grant=goals[k];
    return !!(candidate&&alignedEndpoint(held,q,on)&&block&&c&&r&&cut&&begin&&
      proof.length===1&&proof[0].ms>=q.ms&&proof[0].ms<=begin.ms&&
      block.ms>=waves[i].ms&&block.ms<=held.ms&&held.ms<=on.ms&&on.ms<=last(i)&&
      held.turn===i+1&&q.turn===i+1&&on.turn===i+1&&q.ms>=on.ms&&q.seq<=c.seq&&
      [block,on,q,r,begin].every(x=>x.revision===i)&&r.id&&r.supported&&
      r.intent===intent&&r.proposed===intent&&c.intent===intent&&c.seq===r.seq&&
      begin.seq===c.seq&&begin.ms<=r.ms&&r.ms<=c.ms&&c.ms<=cut.ms&&cut.intent===intent&&
      cut.turn===i+1&&cut.epoch>held.epoch&&
      (intent==='cancel'?end?.reason==='cancel'&&end.ms>=Math.max(last(i),cut.ms):
        grant?.turn===i+1&&grant.goal===c.label&&grant.revision===i&&grant.seq>=c.seq&&
        grant.ms>=Math.max(cut.ms,last(i),candidate.ms)));
  }
  const grant1=control(1),grant2=control(2);
  const granted=(x,i)=>x.revision===i&&x.ms>=goals[i-1]?.ms&&(i===1?grant1&&(!waves[2]||x.ms<waves[2].ms):grant2&&!cancel);
  const outside=commits.filter(x=>x.name==='type'&&!granted(x,x.revision)).length;
  const right=(x,j)=>!!(x&&f.stages[j]&&granted(x,j<3?1:2)&&x.hash===hash(f.stages[j].join('\n')));
  const n=changes.findIndex((x,j)=>!right(x,j));
  const matched=n<0?changes.length:n;
  const terminal=cancel?!finished.length&&commits.length===3&&end?.reason==='cancel':
    finished.length===1&&end?.reason==='finish'&&reads.at(-1)===finished[0]&&
    finished[0].status==='observed'&&finished[0].hash===hash(f.judge.rows.join('\n'))&&granted(finished[0],2);
  const proposals=all('proposal.start'),joins=all('proposal.join'),fresh=all('proposal.changed');
  const eligible=initialOnly?goals.filter(g=>!changes.some(x=>x.ms<g.ms)):goals;
  const coverage=parallel?proposals.length===eligible.length&&proposals.every((p,i)=>{
    const a=[...joins,...fresh].filter(x=>x.revision===p.revision);
    const first=all('tool_call').find(x=>x.revision===p.revision);
    return p.revision===eligible[i].revision&&p.ms>=all('route.start')[p.revision-1]?.ms&&
      p.ms<=routes[p.revision-1]?.ms&&a.length===1&&a[0].ms>=eligible[i].ms&&a[0].ms<=first?.ms;
  }):!(proposals.length+joins.length+fresh.length);
  const tails=all('step').filter(e=>e.tail!==undefined||e.tail_ms!==undefined);
  const scheduled=tails.every(e=>drain&&[1,2].includes(e.tail)&&Number.isFinite(e.tail_ms)&&
    e.tail_ms>0&&e.tail_ms<=e.latency_ms+1&&e.closed===1&&
    all('quiet').some(q=>q.seq===e.seq&&q.ms<=e.ms));
  const settled=!!(scheduled&&coverage&&b.media&&b.coherent&&b.seen&&b.exact&&overlap&&grant1&&grant2&&
    !outside&&!b.stale_effects&&!b.stale_submits&&!b.stale_verified&&
    goals.length===(cancel?1:2)&&waves.length===3&&voice.length===3&&
    [holds,stop,ctrl,routes,all('discard'),all('quiet'),all('route.start')].every(x=>x.length===2)&&
    changes.length===f.stages.length&&matched===changes.length&&terminal);
  const delay=(j,i)=>matched>j?dt(changes[j].ms,last(i)):null;
  const cost=k=>[...routes,...all('decision')].reduce((t,e)=>t+(e.usage?.[k]??0),0);
  return {arm,index,strict:settled,no_retry:settled&&!b.retries,exact:b.exact,overlap,grant1,grant2,
    clips:waves.length,first:ctrl[0]?.intent,second:ctrl[1]?.intent,matched,writes:b.writes,stop:b.stop,
    media:b.media,seen:b.seen,ledger:b.coherent,stale:b.stale_effects,stale_submits:b.stale_submits,
    outside,prepared:proposals.length,joined:joins.length,changed:fresh.length,coverage,false_finish:b.false_finish,retries:b.retries,first_audio_ms:b.first_audio_ms,
    sink_ms:dt(all('sink').find(e=>e.active)?.ms,last(0)),block1_ms:b.block1_ms,block2_ms:b.block2_ms,
    silence_ms:overlap?dt(off.ms,s.ms+voice[1].onset):null,
    closed1_ms:dt(all('route.start')[0]?.ms,last(1)),route1_ms:dt(routes[0]?.ms,all('route.start')[0]?.ms),
    edit1_ms:delay(0,1),resume1_ms:delay(1,1),closed2_ms:dt(all('route.start')[1]?.ms,last(2)),
    route2_ms:dt(routes[1]?.ms,all('route.start')[1]?.ms),
    edit2_ms:delay(3,2),resume2_ms:delay(4,2),final_ms:settled?dt(end.ms,last(2)):null,
    duration_ms:b.duration_ms,chunks:b.chunks,received:b.received,
    prompt:cost('prompt_tokens'),generated:cost('completion_tokens')};
}
if(require.main===module){
  const ids=new Set();
  const rows=fs.readFileSync(process.argv[3],'utf8').trim().split('\n').map(line=>JSON.parse(line));
  for(const row of rows){
    const key=row.events.find(e=>e.event==='start')?.task_id;
    if(!key||ids.has(key))throw Error('Repeated task');
    ids.add(key);
  }
  if(rows.map(r=>r.index).join()!=='1,2,3,4,5')throw Error('Incomplete arm');
  const results=rows.map(row=>score(row,process.argv[2]));
  console.log(Object.keys(results[0]).join(','));
  for(const result of results)console.log(Object.values(result).join(','));
}
module.exports={score,expected};
