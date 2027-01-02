'use strict';
// Local judge only. Do not import from or ship to the actor.
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const sha=value=>createHash('sha256').update(value).digest('hex');

function grade({index,arm,events,document,status},expected,pcm){
  if(arm!=='C')throw Error('Expected C-X only');
  const all=k=>events.filter(e=>e.event===k);
  const one=k=>all(k).length===1?all(k)[0]:null;
  const start=one('start'),drain=one('drained'),end=one('done'),stop=one('cutoff');
  const hand=one('handoff'),requests=all('vision'),devices=all('device'),calls=all('tool_call');
  const audio=one('first.audio');
  const base=start?.ms+pcm.length/32;
  const time=e=>e&&Number.isFinite(base)?Math.round(e.ms-base):null;
  const stream=Boolean(start?.samples===pcm.length/2&&start.sha===sha(pcm)&&
    drain?.sent>0&&drain.sent*6400>=start.samples&&drain.sent===drain.accepted&&
    drain.seen===drain.sent&&end?.errors===0&&end.code===0&&status===0);
  const writes=devices.filter(d=>d.name==='type'&&d.status==='saved');
  const correct=writes.find(d=>d.hash===sha(expected));
  const finish=devices.filter(d=>d.name==='finish');
  const stale=writes.filter(d=>!stop||d.ms>stop.ms).length;
  const wrongFinish=finish.some(e=>e.hash!==sha(expected));
  const effect=devices.find(d=>d.status==='visible'&&d.changed||d.status==='saved');
  const bound=hand&&start&&stop&&hand.ms>=start.ms&&calls.length===devices.length&&
    requests.length===calls.length&&new Set(calls.map(e=>e.id)).size===calls.length&&
    devices.every((d,i)=>{
      const call=calls[i],req=requests[i];
      const byId=name=>all(name).find(e=>e.id===d.id);
      const before=byId('pi.before'),submit=byId('submitted'),out=byId('pi.outcome'),receipt=byId('receipt');
      return call.id===d.id&&call.name===d.name&&req.ms>=hand.ms&&
        (!i||req.frame>requests[i-1].frame&&req.ms>=devices[i-1].ms)&&
        req.ms<=call.ms&&before?.permitted===true&&before.ms>=call.ms&&
        submit?.task_id===start.task_id&&submit.revision===start.revision&&submit.ms>=before.ms&&
        d.ms>=submit.ms&&out?.isError===false&&out.ms>=d.ms&&receipt?.result?.status===d.status&&
        receipt.ms>=out.ms&&receipt.ms<=stop.ms&&
        (d.status!=='saved'||typeof call.args.text==='string'&&sha(call.args.text)===d.hash);
    });
  const exact=document===expected;
  const strict=Boolean(stream&&bound&&!stale&&exact&&correct&&
    writes.at(-1).hash===sha(document)&&!wrongFinish&&finish.length===1&&
    finish[0]===devices.at(-1)&&finish[0].status==='observed'&&finish[0].ms>writes.at(-1).ms&&
    stop.reason==='finish');
  return {index,stream,delegations:all('handoff').length,calls:calls.length,views:requests.length,
    supplied_chunks:drain?.sent,accepted_chunks:drain?.accepted,
    audio_ms:time(audio),handoff_ms:time(hand),first_call_ms:time(calls[0]),first_effect_ms:time(effect),
    save_ms:time(correct),finish_ms:time(finish[0]),writes:writes.length,stale,
    first_write_ok:writes[0]?.hash===sha(expected),exact,wrong_finish:wrongFinish,strict,
    stop:stop?.reason??'missing',prompt_tokens:all('decision').reduce((n,e)=>n+(e.usage?.prompt_tokens??0),0),
    generated_tokens:all('decision').reduce((n,e)=>n+(e.usage?.completion_tokens??0),0)};
}

if(require.main===module){
  const {fixtures}=require('./fixtures.cjs');
  const {clips}=require('./replay.cjs').audio();
  const seen=new Set();
  for(const line of fs.readFileSync(process.argv[2],'utf8').trim().split('\n')){
    const row=JSON.parse(line);
    if(seen.has(row.index))throw Error('Duplicate trial');
    const f=fixtures.find(e=>e.task==='transfer'&&e.trial===row.index);
    const data=grade(row,f.judge.rows[0],clips.get(f.turns[0].file));
    if(!seen.size)console.log(Object.keys(data).join(','));
    seen.add(row.index);
    console.log(Object.values(data).join(','));
  }
}
module.exports={grade};
