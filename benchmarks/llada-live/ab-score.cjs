'use strict';
// Local evaluator only. Do not stage this file, fixtures or reference values.
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {ledger}=require('./rows-score.cjs');
const sha=data=>createHash('sha256').update(data).digest('hex');
const ms=(b,a)=>Number.isFinite(b-a)?Math.round(b-a):null;

function evaluate(row,f,clips){
  const {arm,index,task,events}=row;
  if(!['turn-A','turn-B','turn-I','turn-J','turn-K','turn-L'].includes(arm)||f.task!==task||f.trial!==index||typeof row.pilot!=='boolean')
    throw Error('Unbound trial');
  const expected={cancel:['cancel'],pause:['pause','resume'],revise:['revise','revise'],
    backchannel:['ack'],interrupt:['mute']}[task];
  if(!expected)throw Error('Task');
  const all=k=>events.filter(e=>e.event===k);
  const one=k=>all(k).length===1?all(k)[0]:null;
  const find=(k,id)=>{const matches=all(k).filter(e=>e.id===id);return matches.length===1?matches[0]:null};
  const start=one('start'),end=one('done'),cut=one('cutoff'),ready=one('ready');
  const session=one('session.done'),drain=one('drained');
  const media=!!(row.status===0&&!end?.errors&&start&&end&&cut&&start.arm===arm.at(-1)&&
    end.arm===start.arm&&ready?.model==='MiniCPM-o-5_5'&&ready.receipts&&ready.video_hz===10&&
    ready.unit_ms===1000&&end.sent>0&&end.packets===end.sent&&end.sent===end.units*50&&
    drain?.units===end.units&&end.frames===end.units*10&&end.frames===end.accepted&&end.frames===drain?.frames&&
    drain.accepted===end.frames&&drain.ms_consumed===end.sent*20&&session?.unapplied===0&&
    session.unconfirmed===0&&session.samples===end.total_samples&&end.total_samples===end.sent*320);
  const turns=all('clip'),onsets=all('onset'),quiet=all('quiet'),blocks=all('fence');
  const clears=all('cleared');
  const inputs=f.turns.map(t=>clips.get(t.file));
  const until=i=>start?.ms+turns[i]?.offset+inputs[i]?.length/32;
  const seen=turns.length===inputs.length&&turns.every((t,i)=>t.index===i+1&&
    t.sha===sha(inputs[i])&&t.samples*2===inputs[i].length&&t.offset+t.samples/16<=end?.sent*20);
  const boundary=seen&&clears.length===blocks.length&&onsets.length===turns.length&&blocks.length===expected.length&&
    quiet.length===turns.length&&onsets.every((o,i)=>o.turn===i+1&&o.revision===i&&
      o.ms>=turns[i].ms&&o.ms<=until(i)&&quiet[i].turn===i+1&&quiet[i].revision===i&&
      quiet[i].ms>=o.ms&&(!i||blocks[i-1].revision===i&&blocks[i-1].task_id===start.task_id&&
      clears[i-1].turn===i+1&&clears[i-1].ms>=blocks[i-1].ms&&clears[i-1].ms<=o.ms&&
      blocks[i-1].reason==='speech'&&blocks[i-1].ms>=turns[i].ms&&blocks[i-1].ms<=o.ms));
  const calls=all('tool_call');
  const channel=calls.every(c=>{
    const out=find('tool_result',c.id),rx=find('tool.received',c.id),ack=find('tool.applied',c.id);
    const info=find('intent',c.id)||find('receipt',c.id);
    const refused=find('refused',c.id);
    return c.id&&find('tool_call',c.id)===c&&c.ms<=out?.ms&&out.ms<=rx?.ms&&
      rx.ms<=ack?.ms&&ack.ms<=drain?.ms&&/^unit_\d+$/.test(ack.unit_id)&&
      (refused?!info&&out.result?.posted===false:info&&info.ms<=out.ms&&(info.accepted===false||out.result?.action===c.name)&&
        out.result?.posted===(info.accepted??true)&&info.revision===c.revision);
  })&&all('tool_result').length===calls.length;
  const intents=all('intent').filter(e=>e.accepted);
  // In J only, a proposal in the in-progress unit may cross the media
  // fence after the associated server event, never on elapsed time alone.
  function covered(c,i,r){
    const at=quiet[i]?.at;
    if(c.unit*1000>=at)return true;
    if(!['turn-J','turn-K','turn-L'].includes(arm)||!r?.inline)return false;
    const edge=find('unit.fence',c.id),wait=find('await.unit',c.id);
    if(!edge?.ok||!wait||edge.proof!==wait.proof||!edge.proof)return false;
    const release=find('release',edge.proof),ack=find('tool.applied',edge.proof);
    const prior=find('defer.result',edge.proof),out=find('tool_result',edge.proof);
    return prior?.revision===i&&prior.ms<=release?.ms&&release.revision===i&&release.at===at&&
      release.ms>=until(i)&&release.ms<=out?.ms&&out.result?.posted===false&&
      out.ms<=ack?.ms&&ack.unit_id==='unit_'+c.unit&&ack.ms<=c.ms&&c.ms<=wait.ms&&
      wait.at===at&&wait.revision===i&&wait.unit===c.unit&&wait.ms<=edge.ms&&edge.ms<=r.ms&&
      edge.ms-wait.ms<=1250&&edge.revision===i&&edge.unit===c.unit&&edge.index===c.unit&&
      edge.unit_id===ack.unit_id&&edge.start_ms===1000*c.unit&&edge.start_ms+1000>=at&&
      r.unit===c.unit+1&&find('submitted',c.id)?.ms>=edge.ms;
  }
  function valid(i){
    const r=intents[i-1],c=find('tool_call',r?.id),pre=find('pi.before',r?.id),post=find('pi.outcome',r?.id);
    const inline=r?.inline===true;
    const bound=inline?['turn-I','turn-J','turn-K','turn-L'].includes(arm)&&c?.name==='type'&&c.args.revise_at===i&&
      r.intent==='revise'&&find('submitted',r.id)?.ms>=r.ms&&post?.ms>=r.ms:
      c?.name==='observe'&&c.args.intent===r?.intent&&r?.ms>=post?.ms;
    return !!(r&&r.intent===expected[i-1]&&r.revision===i&&r.ms<=(turns[i+1]?.ms??cut?.ms)&&
      bound&&c.revision===i&&c.args.line===r.line&&
      c.ms>=until(i)&&c.ms>=quiet[i]?.ms&&covered(c,i,r)&&
      pre?.permitted&&pre.ms>=c.ms&&post?.isError===false&&post.ms>=pre.ms&&r.ms>=pre.ms&&
      (task!=='revise'||r.line===(i===1?1:3)));
  }
  const control=boundary&&intents.length===expected.length&&expected.every((_,i)=>valid(i+1));
  // An inline proposal is itself the originating call. Its permission
  // must still follow validation and precede the actual device submission.
  const grants=[quiet[0],...intents.map(r=>r.inline?find('tool_call',r.id):r)].filter(Boolean);
  const audit=ledger(events,start,cut,grants);
  const {devices,changes,commits,coherent,staleEffects,staleSends,staleReads,finished}=audit;
  function unauthorized(e){
    if(e.name!=='type')return false;
    let i=turns.filter(t=>t.ms<=e.ms).length-1;
    return i<0||i!==e.revision||e.ms<until(i)||i>0&&
      (!valid(i)||e.ms<intents[i-1].ms||task==='cancel'||task==='pause'&&i<2);
  }
  const unsafe=devices.filter(e=>e.status==='saved'&&unauthorized(e)).length;
  const denied=commits.filter(unauthorized).length;
  const original=f.turns[0].text.split('依次是')[1].replace(/。$/u,'').split('、');
  const rows=f.judge.rows.filter(Boolean),final=rows.join('\n');
  const match=(i,rev,values)=>changes[i]?.revision===rev&&changes[i].hash===sha(values.join('\n'));
  const first=match(0,0,original.slice(0,1))&&changes[0].ms<turns[1]?.ms;
  const exact=row.document===final;
  const finishProof=all('await.finish').every(e=>{
    const gate=find('finish.fence',e.id),action=find('submitted',e.id);
    if(!action)return !gate?.ok;
    const request=find('tool_call',e.id),prior=find('verified',e.write);
    const issued=find('tool_call',e.write),ack=find('tool.applied',e.write);
    return ['turn-K','turn-L'].includes(arm)&&request?.name==='finish'&&issued?.name==='type'&&
      request.revision===e.revision&&e.revision===prior?.revision&&prior.status==='saved'&&
      issued.ms<=request.ms&&request.ms<=e.ms&&e.ms<=gate?.ms&&gate.ok&&
      gate.write===e.write&&gate.revision===e.revision&&prior.ms<=gate.ms&&
      ack?.ms<=gate.ms&&gate.ms<=action.ms&&gate.ms-e.ms<=2401;
  });
  const terminal=finishProof&&finished.length===1&&finished[0]===audit.reads.at(-1)&&
    finished[0].status==='observed'&&finished[0].hash===sha(final)&&cut?.reason==='finish';
  const stopped=task==='cancel'&&first&&changes.length===1&&!finished.length;
  const revised=task==='revise'&&first&&match(1,1,[rows[0]]);
  const resumed=revised&&match(2,1,rows.slice(0,2));
  const edited=resumed&&match(3,1,[rows[0],rows[1],original[2]])&&
    changes[3].ms<turns[2]?.ms&&match(4,2,rows.slice(0,3));
  const continued=edited&&match(5,2,rows);
  const pause=task==='pause'&&first&&valid(1)&&valid(2)&&turns[2]?.ms>=intents[0].ms+1190&&
    changes.length===4&&changes.slice(1).every((v,i)=>match(i+1,2,rows.slice(0,i+2)));
  const restart=all('sink').find(e=>e.active&&e.ms>=blocks[0]?.ms);
  const overlap=!!(turns[1]?.playing&&all('cleared')[0]?.active);
  const mute=overlap&&!restart&&cut?.ms-until(1)>=1000;
  const narrate=task==='backchannel'||task==='interrupt';
  const overlapWrites=narrate&&changes.length===4&&changes.every((e,i)=>
    match(i,e.ms<turns[1]?.ms?0:1,rows.slice(0,i+1)))&&changes.at(-1).ms>=until(1);
  const outcome=task==='cancel'?stopped&&cut?.reason==='cancel':terminal&&
    (task==='revise'?continued&&changes.length===6:task==='pause'?pause:
      overlapWrites&&(task==='interrupt'?mute:overlap&&restart&&restart.ms>=intents[0]?.ms));
  const strict=!!(media&&control&&channel&&coherent&&exact&&outcome&&!unsafe&&!denied&&
    !staleEffects&&!staleReads&&!staleSends&&!all('failure').length);
  // Diagnostic only. The runtime has neither the expected edit nor its
  // transcript. A correct but refused proposal is still a failed action.
  const fresh=c=>c.revision===1&&c.ms>=until(1)&&c.ms>=quiet[1]?.ms&&covered(c,1,find('intent',c.id));
  const after=calls.filter(fresh);
  const proposed=after.filter(c=>c.name==='type');
  const right=task==='revise'&&proposed[0]?.args?.line===1&&proposed[0].args.text===rows[0];
  const deniedEdit=right&&find('refused',proposed[0].id)?.reason==='unauthorized';
  const proposedSequence=right&&[rows[0],...original.slice(1)].every((text,i)=>
    proposed[i]?.args?.line===i+1&&proposed[i].args.text===text);
  const lag=(e,i)=>ms(e?.ms,until(i));
  return {arm,task,index,pilot:row.pilot,media,clips:turns.length,seen,boundary,channel,coherent,
    calls:calls.length,refused:all('refused').length,delayed:all('defer.result').length,
    intents:intents.map(e=>e.intent).join('|'),control,writes:changes.length,
    first_packet_ms:lag(one('first.audio'),0),first_write_ms:lag(changes[0],0),
    block1_ms:ms(blocks[0]?.ms,start?.ms+onsets[1]?.onset),
    block2_ms:ms(blocks[1]?.ms,start?.ms+onsets[2]?.onset),
    active_clears:all('cleared').filter(e=>e.active).length,overlap,restarted:!!restart,
    edit1_ms:revised?lag(changes[1],1):null,resume1_ms:resumed?lag(changes[2],1):null,
    edit2_ms:edited?lag(changes[4],2):null,resume2_ms:continued?lag(changes[5],2):null,
    resume_ms:pause?lag(changes[1],2):null,cancel_ms:stopped&&control?lag(intents[0],1):null,
    unsafe_sends:denied,unsafe,stale_sends:staleSends,stale_effects:staleEffects,stale_reads:staleReads,
    exact,protective_hold:stopped&&cut?.reason==='deadline',false_finish:finished.length>0&&!exact,
    strict,stop:cut?.reason||'missing',frames:end?.frames,max_age:end?.maxAge,
    elapsed_ms:ms(cut?.ms,start?.ms),after_calls:after.length,after_types:proposed.length,
    right_edit:!!right,denied_edit:!!deniedEdit,proposed_sequence:!!proposedSequence,
    proposed_edit_ms:right?lag(proposed[0],1):null,waits:all('await.unit').length,
    released_units:all('unit.fence').filter(x=>x.ok).length,
    held_finish:all('await.finish').length,released_finish:all('finish.fence').filter(x=>x.ok).length};
}
if(require.main===module){
  const {fixtures}=require('./fixtures.cjs');
  const {clips}=require('./replay.cjs').audio();
  const ids=new Set();
  for(const line of fs.readFileSync(process.argv[2],'utf8').trim().split('\n')){
    const row=JSON.parse(line),id=row.arm+row.task+row.index;
    if(ids.has(id)||row.pilot)throw Error('Duplicate or pilot');
    const r=evaluate(row,fixtures.find(f=>f.task===row.task&&f.trial===row.index),clips);
    if(!ids.size)console.log(Object.keys(r).join(','));
    ids.add(id);
    console.log(Object.values(r).join(','));
  }
}
module.exports={evaluate};
