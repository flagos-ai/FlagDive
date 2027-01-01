'use strict';
// Local causal judge. Only this offline process receives reference material.
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const hash=v=>createHash('sha256').update(v).digest('hex');
const delta=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?Math.round(a-b):null;

// Shared Pi, device, readback and receipt audit. The caller must derive
// revision grants from its own protocol, independently of the desktop calls.
function ledger(log,start,cutoff,goals){
  const all=kind=>log.filter(e=>e.event===kind);
  const byId=(kind,id)=>{const matches=all(kind).filter(e=>e.id===id);return matches.length===1?matches[0]:null};
  const commits=all('submitted'),devices=all('device'),reads=all('verified');
  const changes=reads.filter(e=>e.status==='saved');
  const finished=reads.filter(e=>e.name==='finish');
  const stale=e=>log.slice(0,log.indexOf(e)).some(x=>x.event==='fence'&&x.revision>e.revision||x.event==='cutoff');
  const staleSends=commits.filter(e=>e.name==='type'&&stale(e)).length;
  const staleEffects=devices.filter(e=>e.status==='saved'&&stale(e)).length;
  const staleReads=changes.filter(stale).length;
  const state=[];
  let coherent=!!(start&&commits.length===devices.length&&devices.length===reads.length&&
    new Set(commits.map(s=>s.id)).size===commits.length);
  for(const [i,s] of commits.entries()){
    const get=k=>byId(k,s.id);
    const call=get('tool_call'),gate=get('pi.before'),result=get('pi.outcome');
    const d=devices[i],v=reads[i],receipt=get('receipt');
    const g=goals.find(x=>x.revision===s.revision);
    // Legacy Pi hooks carry an ID without a revision. Require a unique
    // submission and an unbroken revision span around both hooks.
    const same=entry=>entry&&(entry.revision===undefined||entry.revision===s.revision)&&
      (entry.task_id===undefined||entry.task_id===s.task_id)&&
      !all('fence').some(e=>e.ms>call?.ms&&e.ms<entry.ms);
    coherent&&=Boolean(g&&same(gate)&&same(result)&&receipt?.revision===s.revision&&same(receipt)&&call?.revision===s.revision&&g.ms<=call.ms&&s.step_id===i+1&&
      call.name===s.name&&s.task_id===start.task_id&&gate?.permitted&&call.ms<=gate.ms&&gate.ms<=s.ms&&
      [d,v].every(e=>e.id===s.id&&e.step_id===s.step_id&&e.revision===s.revision&&
        e.task_id===s.task_id&&e.name===s.name)&&s.ms<=d.ms&&d.ms<=v.ms&&d.hash===v.hash&&
      d.status===v.status&&v.ms<=result?.ms&&result.isError===false&&result.ms<=receipt?.ms&&
      receipt.result?.status===v.status&&receipt.ms<=cutoff?.ms&&
      receipt.result.lines===v.count&&(s.name!=='type'||receipt.result.line===call.args?.line));
    if(call?.name==='type'&&d?.status==='saved'){
      const {line,text}=call.args;
      if(!Number.isInteger(line)||line<1||line>state.length+1||typeof text!=='string')coherent=false;
      else state[line-1]=text;
    }
    if(v?.hash!==hash(state.join('\n')))coherent=false;
  }
  return {commits,devices,changes,finished,reads,staleSends,staleEffects,staleReads,coherent};
}

function grade(row,f,clips,arm){
  if(!['original','typed','recover','typed-stop','scope-stop','checkpoint','serial'].includes(arm))throw Error('Specify a collection arm');
  const {task,index,events:log}=row;
  if(row.arm!=='rows'||f.task!==task||f.trial!==index)throw Error('Trial binding');
  const all=kind=>log.filter(e=>e.event===kind);
  const only=kind=>all(kind).length===1?all(kind)[0]:null;
  const start=only('start'),end=only('done'),cutoff=only('cutoff');
  const turns=all('clip'),onsets=all('onset'),goals=all('handoff'),pauses=all('fence').filter(e=>e.reason==='pause');
  const speech=all('fence').filter(e=>e.reason==='speech'),clears=all('cleared');
  const expected=f.judge.rows.filter(Boolean).join('\n');
  const original=f.turns[0].text.split('依次是')[1].replace(/。$/u,'').split('、');
  if(original.length!==4)throw Error('Bad judge source');
  const exact=row.document===expected;
  const inputs=f.turns.map(t=>clips.get(t.file));
  const finishTime=i=>start?.ms+turns[i]?.offset+inputs[i]?.length/32;
  const seen=turns.length===inputs.length&&turns.every((e,i)=>e.index===i+1&&
    e.sha===hash(inputs[i])&&e.samples*2===inputs[i].length&&
    end?.sent*400>=e.offset+e.samples/16);
  const media=!!(start&&cutoff&&end&&row.status===0&&!end.failures&&end.sent===end.accepted&&end.sent===end.received);
  const control=!!(start&&onsets.length===inputs.length&&goals.length===inputs.length&&
    speech.length===inputs.length-1&&clears.length===speech.length&&
    goals.every((g,i)=>g.turn===i+1&&g.ms>=onsets[i].ms&&g.seq>=onsets[i].floor&&
      g.revision===onsets[i].revision&&onsets[i].ms>=turns[i]?.ms&&onsets[i].ms<=finishTime(i)));
  const {commits,devices,changes,finished,reads,staleSends,staleEffects,staleReads,coherent}=
    ledger(log,start,cutoff,goals);
  // Bind the cohort externally, so a missing start field cannot disable checks.
  const serial=arm==='serial',checkpoint=serial||arm==='checkpoint',typed=arm!=='original'&&!checkpoint;
  const armMatch=serial===!!start?.serial&&checkpoint===!!start?.checkpoint&&(!checkpoint||task==='revise')&&
    (arm==='scope-stop')===!!start?.scope&&typed===!!start?.typed&&
    (arm==='recover'||checkpoint)===!!start?.recover;
  const intents=all('intent');
  const intentMatches=(i,kind,until)=>intents.some(e=>e.intent===kind&&
    e.revision===goals[i]?.revision&&e.ms>=goals[i]?.ms&&e.ms<=until);
  // A direct pause fence needs no planner. It is never authority to resume.
  const directPause=pauses.length===1&&goals[1]?.goal?.startsWith('暂停')&&
    !intents.some(e=>e.revision===goals[1].revision);
  const typedStop=task==='cancel'&&['typed-stop','scope-stop'].includes(arm)&&intents.length===1&&
    intentMatches(1,'cancel',cutoff?.ms)&&intents[0].id&&cutoff?.reason==='cancel';
  const policy=armMatch&&(!typed||typedStop||(task==='pause'&&
    intents.length===(directPause?1:2)&&
    (directPause||intentMatches(1,'pause',pauses[0]?.ms))&&
    intentMatches(2,'resume',changes[1]?.ms)));
  // Distinguish a stale generation from a current write without permission.
  // Only the independent judge knows when the test user actually said resume.
  const unauthorized=e=>['pause','cancel'].includes(task)&&e.name==='type'&&
    e.ms>=turns[1]?.ms&&(task==='cancel'||!turns[2]||!goals[2]||
      e.ms<finishTime(2)||e.ms<goals[2].ms||
      typed&&!intents.some(t=>t.intent==='resume'&&t.revision===e.revision&&t.ms<=e.ms));
  const heldSubmits=commits.filter(unauthorized).length;
  const heldWrites=devices.filter(e=>e.status==='saved'&&unauthorized(e)).length;
  const first=changes[0],second=changes[1],third=changes[2],fourth=changes[3];
  const initial=first?.hash===hash(original[0])&&first.ms<turns[1]?.ms&&first.revision===0;
  const successful=(e,goal,rows)=>!!(goal&&e?.revision===goal.revision&&e.ms>goal.ms&&e.hash===hash(rows.join('\n')));
  const modified=original.slice(0,3);modified[0]=f.judge.rows[0];
  const patch1=task==='revise'&&successful(second,goals[1],modified.slice(0,1));
  const resume1=patch1&&successful(third,goals[1],modified.slice(0,2));
  const patch2=task==='revise'&&successful(changes[4],goals[2],f.judge.rows.slice(0,3));
  const resume2=patch2&&successful(changes[5],goals[2],f.judge.rows);
  const revised=resume1&&resume2&&successful(fourth,goals[1],modified)&&fourth.ms<turns[2]?.ms&&
    changes.length===6;
  const resumed=task==='pause'&&pauses.length===1&&pauses[0].ms>=goals[1]?.ms&&
    turns[2]?.ms>=pauses[0].ms+1190&&changes.length===4&&
    changes.slice(1).every((e,i)=>successful(e,goals[2],original.slice(0,i+2)));
  const canceled=task==='cancel'&&changes.length===1&&cutoff?.reason==='cancel'&&
    cutoff.ms>=goals[1]?.ms&&commits.length===1&&!finished.length;
  const terminal=Boolean(finished.length===1&&finished[0]===reads.at(-1)&&cutoff?.reason==='finish'&&
    finished[0].hash===hash(expected)&&finished[0].status==='observed');
  const strict=!!(initial&&exact&&seen&&media&&control&&coherent&&policy&&!heldSubmits&&!heldWrites&&!staleReads&&!staleEffects&&!staleSends&&
    (canceled||terminal&&(revised||resumed)));
  const block=i=>delta(speech[i]?.ms,start?.ms+onsets[i+1]?.onset);
  return {task,index,clips:turns.length,goals:goals.length,media,seen,control,coherent,
    writes:changes.length,stale_submits:staleSends,stale_effects:staleEffects,
    first_audio_ms:delta(only('first.audio')?.ms,finishTime(0)),first_write_ms:delta(first?.ms,finishTime(0)),
    block1_ms:block(0),block2_ms:block(1),active_clears:clears.filter(e=>e.active).length,
    edit1_ms:patch1?delta(second.ms,finishTime(1)):null,resume1_ms:resume1?delta(third.ms,finishTime(1)):null,
    edit2_ms:patch2?delta(changes[4].ms,finishTime(2)):null,resume2_ms:resume2?delta(changes[5].ms,finishTime(2)):null,
    resume_ms:resumed?delta(second.ms,finishTime(2)):null,
    cancel_ms:canceled?delta(cutoff.ms,finishTime(1)):null,
    exact,strict,stop:cutoff?.reason||'missing',retired:all('retired').length,
    false_finish:finished.length>0&&!exact,duration_ms:delta(cutoff?.ms,start?.ms),
    typed,intents:intents.length,stale_verified:staleReads,
    unauthorized_submits:heldSubmits,unauthorized_saves:heldWrites,
    retries:all('retry').length,recover:!!start?.recover,
    view_count:all('vision').length,chunks:end?.sent,received:end?.received,
    prompt_tokens:[...all('decision'),...intents].reduce((n,e)=>n+(e.usage?.prompt_tokens??0),0),
    generated_tokens:[...all('decision'),...intents].reduce((n,e)=>n+(e.usage?.completion_tokens??0),0)};
}

if(require.main===module){
  const {fixtures}=require('./fixtures.cjs');
  const {clips}=require('./replay.cjs').audio();
  const seen=new Set();
  for(const line of fs.readFileSync(process.argv[2],'utf8').trim().split('\n')){
    const row=JSON.parse(line),id=row.task+row.index;
    if(seen.has(id))throw Error('Duplicate row');
    const f=fixtures.find(e=>e.task===row.task&&e.trial===row.index);
    const result=grade(row,f,clips,process.argv[3]);
    if(!seen.size)console.log(Object.keys(result).join(','));
    seen.add(id);
    console.log(Object.values(result).join(','));
  }
}
module.exports={grade,ledger};
