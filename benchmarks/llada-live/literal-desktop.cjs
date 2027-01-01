'use strict';
// Do not conflate an accurate incoming delegation with a verified desktop result.
const fs=require('node:fs');
const path=require('node:path');
const {score}=require('./duet-score.cjs');
const {fixtures}=require('./fixtures.cjs');
const {hash}=require('./row-device.cjs');
const dt=(a,b)=>Number.isFinite(a-b)?Math.round(a-b):null;
function evidence(arm,row){
  const grade=score(row,arm);
  const all=type=>row.events.filter(e=>e.event===type);
  const [start]=all('start'),[candidate]=all('candidate'),[first,second]=all('clip');
  const pcmEnd=start.ms+first.offset+first.samples/16;
  const anchors=all('step').filter(e=>e.seq===candidate?.seq);
  const expected=fixtures.find(f=>f.task===row.task&&f.trial===row.index);
  const terms=expected.turns[0].text.split('依次是')[1].slice(0,-1).split('、');
  const goal=candidate?.goal??'';
  const pos=terms.map(t=>goal.indexOf(t));
  const valid=!!(all('candidate').length===1&&candidate.ms>=pcmEnd&&anchors.length===1&&
    ['response','backchannel'].includes(anchors[0].goal));
  if(grade.strict&&!valid)throw Error('Missing opening evidence');
  const orders=pos.every((at,i)=>at>=0&&(!i||at>=pos[i-1]+terms[i-1].length));
  const firstWrite=all('submitted').find(e=>e.name==='type');
  const later=all('verified').filter(e=>e.status==='saved');
  const images=all('vision').map(e=>e.frame);
  const nextImages=later.filter((e,i)=>i<later.length-1&&all('vision').some(v=>v.ms>=e.ms&&
    v.ms<=later[i+1].ms&&v.frame>all('submitted').find(s=>s.id===e.id)?.frame)).length;
  const fixes=all('retry').filter(e=>e.status==='scope');
  for(const retry of fixes){
    const previous=all('vision').find(x=>x.step===retry.step&&x.revision===retry.revision);
    if(!previous||previous.ms>retry.ms||previous.frame>=retry.frame||
        all('submitted').some(x=>x.revision===retry.revision&&x.ms>=previous.ms&&x.ms<=retry.ms))
      throw Error('Unproven pre-dispatch repair');
    if(all('retry').filter(x=>x.revision===retry.revision&&x.status==='scope').length>1)
      throw Error('Multiple scope repairs');
  }
  const legs={};
  for(const rev of [1,2]){
    const wave=all('clip')[rev],end=start.ms+wave?.offset+wave?.samples/16;
    const quiet=all('quiet').find(e=>e.revision===rev);
    const closed=all('route.start').find(e=>e.revision===rev);
    const routed=all('route.end').find(e=>e.revision===rev);
    const steps=all('step').filter(e=>e.seq>=quiet?.seq&&e.seq<=closed?.seq&&
      ['response','backchannel'].includes(e.control));
    const committed=all('submitted').find(e=>e.revision===rev&&e.name==='type');
    const saved=later.find(e=>e.id===committed?.id);
    const first=steps[0];
    const leg={
      quiet:dt(quiet?.ms,end),
      packet_wait:dt(start.ms+(quiet?.seq+1)*400,quiet?.ms),
      first_response:dt(first?.ms,start.ms+(quiet?.seq+1)*400),
      closure:dt(closed?.ms,first?.ms),
      routing:dt(routed?.ms,closed?.ms),
      submit:dt(committed?.ms,routed?.ms),
      effect:dt(saved?.ms,committed?.ms)
    };
    if(saved&&Object.values(leg).every(Number.isFinite)){
      const total=Object.values(leg).reduce((s,x)=>s+x,0);
      if(Math.abs(total-dt(saved.ms,end))>4)throw Error('Timing mismatch');
    }
    for(const [name,value] of Object.entries(leg))legs[name+rev+'_ms']=value;
  }
  return {arm,index:row.index,strict:grade.strict,opening:valid,terms:valid&&orders,
    candidate_ms:dt(candidate?.ms,pcmEnd),overlap_before_candidate:second?.ms<candidate?.ms,
    first_submit_ms:dt(firstWrite?.ms,start.ms+second?.offset+second?.samples/16),
    first_device_ms:dt(later[0]?.ms,firstWrite?.ms),
    views:images.length,next_views:nextImages,between_writes:Math.max(0,later.length-1),
    scope_retries:fixes.length,...legs,sha:goal?hash(goal):''};
}
if(require.main===module){
  const records=[];
  for(const arm of process.argv.slice(3)){
    const prefix=arm.startsWith('duet-indexed')?'lt5':arm.startsWith('duet-positions')?'lt4':'lt2';
    const raw=fs.readFileSync(path.join(process.argv[2],prefix+'-all-'+arm+'.log'),'utf8');
    const batch=raw.trim().split('\n').map(line=>evidence(arm,JSON.parse(line)));
    if(batch.map(x=>x.index).join()!=='1,2,3,4,5')throw Error('Invalid block');
    records.push(...batch);
  }
  console.log(Object.keys(records[0]).join(','));
  for(const x of records)console.log(Object.values(x).join(','));
}
module.exports={evidence};
