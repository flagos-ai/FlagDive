'use strict';
// Post-run judge. Never imported by the actor or exposed to the GPU service.
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const sha=data=>createHash('sha256').update(data).digest('hex');

function score({arm,index,events,document,status},expected,pcm){
  const rows=type=>events.filter(r=>r.event===type);
  const start=rows('start')[0],done=rows('done')[0],drain=rows('drained')[0];
  const origin=start?.ms+pcm.length/32;
  const time=row=>row&&Number.isFinite(origin)?Math.round(row.ms-origin):null;
  const effects=rows('device');
  const valid=effects.filter(e=>e.status==='visible'&&e.changed||e.status==='saved');
  const writes=valid.filter(e=>e.status==='saved');
  const cutoff=rows('cutoff')[0];
  const stale=writes.filter(e=>cutoff&&e.ms>cutoff.ms);
  const readback=writes.find(e=>e.hash===sha(expected));
  const first=writes[0]?.hash===sha(expected);
  const file=document===expected;
  const verified=file&&readback&&writes.at(-1)?.hash===sha(document);
  const finishes=effects.filter(e=>e.name==='finish');
  const finish=finishes.length===1?finishes[0]:null;
  const checked=[...valid,...finishes];
  const unique=checked.every(e=>e.id!==undefined&&e.id!==null&&e.id!=='')&&
    new Set(checked.map(e=>e.id)).size===checked.length;
  const corresponding=unique&&checked.every(e=>
    rows('pi.before').some(p=>p.id===e.id&&p.permitted&&p.ms<=e.ms)&&
    rows('pi.outcome').some(p=>p.id===e.id&&p.isError===false&&p.ms>=e.ms)&&
    rows('tool_call').some(p=>p.id===e.id&&p.name===e.name&&p.ms<=e.ms)&&
    rows('tool.applied').some(p=>p.id===e.id&&p.ms>=e.ms));
  const closed=rows('session.done')[0];
  const stream=!!(start&&done&&drain&&closed?.unapplied===0&&closed.unconfirmed===0&&
    closed.samples===done.units*16000&&drain.units===done.units&&status===0&&!done.errors&&done.accepted===done.frames&&
    done.frames>0&&done.frames===done.units*10&&done.frames===drain.accepted&&
    start.samples===pcm.length/2&&start.sha===sha(pcm));
  const lastSave=writes.at(-1);
  const finished=Boolean(finish?.status==='observed'&&lastSave&&finish.ms>lastSave.ms);
  const calls=rows('tool_call').length;
  const firstCall=rows('tool_call')[0];
  const claimed=effects.some(e=>e.name==='finish'&&e.hash!==sha(expected));
  const stopped=Boolean(rows('cutoff').length===1&&cutoff.reason==='finish'&&Number.isFinite(cutoff.ms)&&
    effects.every(e=>e.ms<=cutoff.ms));
  return {arm,index,stream,calls,applied:rows('tool.applied').length,
    first_effect_ms:time(valid[0]),first_audio_ms:time(rows('first.audio')[0]),
    first_call_ms:time(firstCall),
    save_ms:time(readback),
    save_to_cutoff_ms:cutoff&&readback&&Number.isFinite(cutoff.ms)&&Number.isFinite(readback.ms)?
      Math.round(cutoff.ms-readback.ms):null,
    finish_ms:time(effects.find(e=>e.name==='finish')),
    writes:writes.length,stale:stale.length,claimed_wrong:claimed,exact:file,first_write_ok:first,
    completed:Boolean(verified&&corresponding&&stream&&!stale.length&&finished&&!claimed&&stopped),
    frames:done?.frames,accepted:done?.accepted,changed:done?.changed,reused:done?.reused,
    max_age_ms:done?.lag,stop:cutoff?.reason||'missing'};
}

if(require.main===module){
  const {fixtures}=require('./fixtures.cjs');
  const {audio}=require('./replay.cjs');
  const {clips}=audio();
  const lines=fs.readFileSync(process.argv[2],'utf8').trim().split('\n');
  let keys;
  for(const line of lines){
    const input=JSON.parse(line);
    const f=fixtures.find(f=>f.task==='transfer'&&f.trial===input.index);
    const result=score(input,f.judge.rows[0],clips.get(f.turns[0].file));
    if(!keys){keys=Object.keys(result);console.log(keys.join(','))}
    console.log(keys.map(k=>result[k]??'').join(','));
  }
}
module.exports={score};
