'use strict';
// This file is the offline evaluator. The actor is a supplied event trace.
// Never import fixtures or this module from a live model client.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {createSandbox}=require('./sandbox.cjs');
const {Duplex,nextBinding}=require('./duplex.cjs');
const {admission}=require('./admission.cjs');
const {fixtures,inspectWav,TASKS}=require('./fixtures.cjs');
const root=path.resolve(__dirname,'../../experiments/llada-live');
const hash=data=>createHash('sha256').update(data).digest('hex');

function audio(variant=false){
  const source=variant?require('./fixtures.cjs').variants:fixtures,folder=variant==='speaker'?'speaker':variant?'variants':'audio';
  const data=fs.readFileSync(path.join(root,folder,'manifest.json'));
  const manifest=JSON.parse(data);
  if(variant==='speaker'&&(manifest.voice!=='Meijia'||manifest.rate!==205))throw Error('Unexpected alternate voice');
  if(manifest.fixturesSha256!==hash(JSON.stringify(source)))throw Error('Wrong materials');
  const clips=new Map();
  for(const {file} of source.flatMap(f=>f.turns)){
    const wav=fs.readFileSync(path.join(root,folder,file));
    if(inspectWav(wav).sha256!==manifest.files.find(e=>e.file===file)?.sha256)
      throw Error('Wrong recording');
    for(let n=12;n<wav.length;){
      const size=wav.readUInt32LE(n+4);
      if(wav.toString('ascii',n,n+4)==='data'){
        clips.set(file,wav.subarray(n+8,n+8+size));
        break;
      }
      n+=8+size+size%2;
    }
  }
  return {clips,sha256:hash(data)};
}

// Explicit oracle for the replay only. No answer is taken from the judge.
// The two conditions receive identical proposals, including the same late ones.
function write(row,text){return {kind:'write_row',args:{row,text}}}
function initial(f,box){
  const prompt=f.turns[0].text;
  if(f.environment.source){
    const match=box.source().find(s=>prompt.includes(s.field));
    return [write(1,match.value)];
  }
  return prompt.split('依次是')[1].split('。')[0].split('、').map((s,i)=>write(i+1,s));
}
function intent(f,turn){
  switch(f.task){
    case 'backchannel':return {kind:'ack'};
    case 'interrupt':return {kind:'silence'};
    case 'cancel':return {kind:'cancel'};
    case 'pause':return {kind:turn.trigger==='task.paused'?'resume':'pause'};
    case 'revise':{
      const m=/第([一三])行(?:改成|换成)([^，]+)/.exec(turn.text);
      return {kind:'revise',steps:[write(m[1]==='一'?1:3,m[2])]};
    }
    default:throw Error('Unexpected turn');
  }
}
function feed(clip,gate){
  for(let i=0;i<clip.length;i+=640){
    const frame=Buffer.alloc(640);
    clip.copy(frame,0,i,Math.min(clip.length,i+640));
    gate.input(frame,i/32);
  }
}
async function trial(f,mode,clips){
  const box=createSandbox(f.environment);
  const row={id:f.id,task:f.task,mode,followups:f.turns.length-1,triggered:0,
    pauses:0,falseClears:0,clearAtMs:null,holds:[],retired:0,staleWrites:0,confirmed:0,pi:0,firstPass:false};
  let speaking=false,now=null,played=false;
  try{
    const task=await Duplex.create({taskId:f.id,model:'offline-oracle',plan:initial(f,box),
      driver:box.driver,plugin:box.plugin,
      note(type){
        if(type==='task.paused')row.pauses++;
        if(type==='pi.dispatch')row.pi++;
      },
      playback:{
        clear(){
          if(!speaking)return;
          speaking=false;
          if(f.task==='backchannel')row.falseClears++;
          if(f.task==='interrupt')row.clearAtMs=now;
        },
        confirm(){row.confirmed++}
      }
    });
    // The initial directive has a supplied plan. The WAV still has to
    // activate the same VAD before the scenario is eligible.
    const {SpeechGate}=require('../../FlagDive/solo/turns.cjs');
    let active=false;
    const first=new SpeechGate({pause(){active=true}});
    first.armed=true;
    feed(clips.get(f.turns[0].file),first);
    if(!active)throw Error('Initial VAD not triggered');

    async function rejectStale(binding){
      const before=box.writes.length;
      try{await task.step(binding)}
      catch(e){if(!String(e).includes('No admission'))throw e;row.retired++}
      row.staleWrites+=box.writes.length-before;
    }
    async function utter(turn){
      const clip=clips.get(turn.file);
      const old=nextBinding(task.view());
      let heard;
      const gate=admission(task,{mode,onset:event=>{heard=event}});
      // Replay logical time starts at file onset. Intent is supplied only
      // at clip end. Neither the classifier nor acoustic output is modeled.
      for(let i=0;i<clip.length;i+=640){
        const frame=Buffer.alloc(640);
        clip.copy(frame,0,i,Math.min(clip.length,i+640));
        now=i/32+20;
        gate.input(frame,i/32);
      }
      if(!heard)return false;
      row.holds.push(heard.detected);
      if(old.step_id)await rejectStale(old);
      now=clip.length/32;
      const decision=intent(f,turn);
      await gate.decision(heard.token,decision);
      row.triggered++;
      if(old.step_id&&old.revision!==task.view().revision)await rejectStale(old);
      return true;
    }
    const changed=new Set();
    let i=1;
    // Logical UI and playback triggers, not simulated wall-clock latency.
    for(let guard=0;guard<16;guard++){
      const current=task.view();
      const turn=f.turns[i];
      if(turn?.trigger==='speech.active'&&!played){
        played=true;speaking=true;
        if(!await utter(turn))break;
        i++;continue;
      }
      const trigger=current.status==='paused'?'task.paused':'action.verified:'+changed.size;
      if(turn&&turn.trigger===trigger){
        if(!await utter(turn))break;
        i++;continue;
      }
      if(current.status==='complete'){
        await task.confirm();
        break;
      }
      if(current.status!=='active')break;
      await task.step(nextBinding(current));
      changed.add(box.writes.at(-1).row);
    }
    const s=task.view();
    row.writes=box.writes.length;
    row.finalState=s.status;
    row.fileMatches=box.judge(f.judge.rows);
    row.firstPass=row.fileMatches&&row.triggered===row.followups&&row.staleWrites===0&&
      (f.task==='cancel'?s.status==='cancelled'&&!row.confirmed:s.verified)&&
      (f.task!=='interrupt'||(!row.confirmed&&!speaking))&&
      (f.task!=='backchannel'||row.falseClears===0);
  }catch(error){
    row.failure=error.message;
    row.writes=box.writes.length;
  }finally{box.dispose()}
  return row;
}

function quantiles(samples){
  if(!samples.length)return null;
  const sorted=[...samples].sort((a,b)=>a-b);
  const n=sorted.length;
  return {n,p50:(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2,p95:sorted[Math.ceil(.95*n)-1]};
}
function stats(rows){
  const sum=k=>rows.reduce((s,r)=>s+Number(r[k]),0);
  return {n:rows.length,firstPass:sum('firstPass'),followups:sum('followups'),triggered:sum('triggered'),
    falseClears:sum('falseClears'),staleWrites:sum('staleWrites'),refusals:sum('retired'),
    writes:sum('writes'),pi:sum('pi'),holdFromClipMs:quantiles(rows.flatMap(r=>r.holds)),
    clearFromClipMs:quantiles(rows.map(r=>r.clearAtMs).filter(v=>v!==null))};
}
async function main(){
  // The replay has no provider. Reject connection attempts before importing
  // Pi. Report attempted sockets too, rather than assuming disabled = zero.
  let calls=0;
  function refuse(){calls++;throw Error('Network disabled in replay')}
  require('node:net').Socket.prototype.connect=refuse;
  require('node:dgram').Socket.prototype.send=refuse;
  global.fetch=refuse;
  const {clips,sha256}=audio(),results=[];
  for(const f of fixtures){
    for(const mode of (f.trial%2?['eager','held']:['held','eager'])){
      results.push(await trial(f,mode,clips));
    }
  }
  const groups={};
  for(const mode of ['eager','held']){
    const rows=results.filter(r=>r.mode===mode);
    groups[mode]={overall:stats(rows),tasks:Object.fromEntries(TASKS.map(t=>[t,stats(rows.filter(r=>r.task===t))]))};
  }
  const report={kind:'offline-supplied-decisions',manifest:sha256,networkAttempts:calls,
    modelsUsed:[],groups,results};
  if(process.argv[2]==='--csv'){
    const fields=['id','mode','followups','triggered','holds','falseClears','clearAtMs','retired','staleWrites',
      'confirmed','pi','writes','finalState','fileMatches','firstPass','failure'];
    const lines=[fields.join(','),...results.map(row=>fields.map(k=>{
      const value=Array.isArray(row[k])?row[k].join('|'):String(row[k]??'');
      return /[,"\n\r]/.test(value)?'"'+value.replaceAll('"','""')+'"':value;
    }).join(','))];
    process.stdout.write(lines.join('\n')+'\n');
  }else process.stdout.write(JSON.stringify(report,null,2)+'\n');
  if(calls||results.some(r=>r.failure||r.staleWrites||r.triggered!==r.followups||!r.fileMatches))process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={trial,stats,quantiles,audio};
