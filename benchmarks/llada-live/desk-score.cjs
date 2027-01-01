'use strict';
// Post-run judge. Never imported by the actor or exposed to the GPU service.
const {fixtures}=require('./fixtures.cjs');
const {audio}=require('./replay.cjs');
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
  const corresponding=valid.every(e=>
    rows('pi.before').some(p=>p.id===e.id&&p.permitted&&p.ms<=e.ms)&&
    rows('pi.outcome').some(p=>p.id===e.id&&!p.isError&&p.ms>=e.ms)&&
    rows('tool_call').some(p=>p.id===e.id&&p.name===e.name&&p.ms<=e.ms));
  const stream=!!(start&&done&&drain&&status===0&&!done.errors&&done.accepted===done.frames&&
    done.frames>0&&done.frames===done.units*10&&done.frames===drain.accepted&&
    start.samples===pcm.length/2&&start.sha===sha(pcm));
  const finished=effects.some(e=>e.name==='finish'&&readback&&e.ms>=readback.ms);
  const calls=rows('tool_call').length;
  const claimed=effects.some(e=>e.name==='finish'&&e.hash!==sha(expected));
  return {arm,index,stream,calls,applied:rows('tool.applied').length,
    first_effect_ms:time(valid[0]),first_audio_ms:time(rows('first.audio')[0]),
    save_ms:time(readback),finish_ms:time(effects.find(e=>e.name==='finish')),
    writes:writes.length,stale:stale.length,claimed_wrong:claimed,exact:file,first_write_ok:first,
    completed:Boolean(verified&&corresponding&&stream&&!stale.length&&finished&&!claimed),
    frames:done?.frames,accepted:done?.accepted,changed:done?.changed,reused:done?.reused,
    max_age_ms:done?.lag,stop:cutoff?.reason||'missing'};
}

if(require.main===module){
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
