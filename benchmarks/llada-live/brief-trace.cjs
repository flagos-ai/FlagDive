'use strict';
// Offline only. Keep per-attempt transport failures, consent and action timing
// separate from the editor and voice outcome judges.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const split=require('./split-score.cjs');
const guard=require('./guard-score.cjs');
const deferred=require('./deferred-score.cjs');
const {digest}=require('./phase-route.cjs');
assert([undefined,'playback'].includes(process.argv[3]));
const playback=process.argv[3]==='playback';
const baseline=playback?'listen-proof':'listen-drain';
const ids=new Set(),pairs=new Map(),actions=new Set();
function inspect(row,arm){
  const all=k=>row.events.filter(e=>e.event===k);
  function one(k){const list=all(k);assert.equal(list.length,1);return list[0]}
  const start=one('start'),done=one('done'),end=one('cutoff'),clips=all('clip');
  assert(start.task_id&&!ids.has(start.task_id));
  ids.add(start.task_id);
  const key=row.task+row.index;
  const resume=arm==='listen-resume',hold=arm.startsWith('guard-');
  assert.equal(!!start.allowResume,resume);
  if(arm===baseline){
    assert(!pairs.has(key));
    pairs.set(key,clips.map(x=>x.sha));
  }
  else assert.deepEqual(clips.slice(0,hold||resume?1:2).map(x=>x.sha),pairs.get(key).slice(0,hold||resume?1:2));
  const judge=resume?deferred.score(row):hold?guard.audit(row,arm):split.score(row,arm);
  const rejected=all('lane.rejected'),routes=all('route.end');
  const saves=all('verified').filter(e=>e.status==='saved');
  const commands=all('submitted'),views=all('vision');
  for(const e of commands){
    assert(e.id&&!actions.has(e.id));
    actions.add(e.id);
  }
  const recent=commands.slice(1).filter((s,i)=>views.some(v=>
    v.ms>=saves[i]?.ms&&v.ms<s.ms&&v.frame>commands[i].frame&&v.frame<=s.frame)).length;
  const reviewed=routes.filter(r=>r.first).length;
  const first=clips[0],last=clips.at(-1);
  const from=(e,clip=last)=>e?Math.round(e.ms-start.ms-clip.offset-clip.samples/16):null;
  return {arm,task:row.task,index:row.index,strict:judge.strict,
    independent_first:judge.strict&&!reviewed&&!all('retry').length,reviewed,
    labels:all('classification').map(e=>digest(e.label)).join('/'),
    failure:rejected.map(e=>e.reason).join('/'),tail_rejected:rejected.reduce((n,r)=>n+r.tail,0),
    stop:end.reason,sent:done.sent,accepted:done.accepted,received:done.received,
    audio_ms:from(all('first.audio')[0],first),sink_ms:from(all('sink').find(e=>e.active),first),
    issue_ms:from(commands[0]),saved_ms:from(saves[0]),end_ms:from(end),
    writes:saves.length,followups:Math.max(0,commands.length-1),fresh:recent};
}
const data=[];
for(const arm of playback?['listen-proof','voice-proof','guard-voice-proof']:['listen-drain','listen-proof','guard-listen-proof','listen-resume']){
  const file=(playback?'vm1':arm==='listen-resume'?'br1':'bx1')+'-all-'+arm+'.log';
  const lines=fs.readFileSync(path.join(process.argv[2],file),'utf8').trim().split('\n');
  const rows=lines.map(JSON.parse);
  assert.equal(rows.length,arm==='listen-resume'?5:10);
  assert.equal(new Set(rows.map(r=>r.task+r.index)).size,rows.length);
  data.push(...rows.map(row=>inspect(row,arm)));
}
console.log(Object.keys(data[0]).join(','));
for(const row of data)console.log(Object.values(row).join(','));
