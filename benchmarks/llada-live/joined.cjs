'use strict';
// C-X one-utterance lab. The upstream Bridge and LiveWire must agree.
// A new delegation fences this one-shot trial instead of silently resubmitting.
const fs=require('node:fs');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const {createHash,randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {join}=require('node:path');
const {LiveWire}=require('./wire.cjs');
const {desktop,tools,run}=require('./desk-run.cjs');
const {model,plan}=require('./venus-channel.cjs');
const hash=s=>createHash('sha256').update(s).digest('hex');

function session(){
  const wire=new LiveWire();
  let active;
  return {
    receive({kind,config,packet,goals}){
      if(kind==='start')wire.receive(config);
      if(kind!=='chunk')return;
      if(!wire.ready||packet?.seq!==wire.lastSeq+1)throw Error('Voice stream gap');
      const request=wire.receive(packet);
      if(JSON.stringify(request?.goals??[])!==JSON.stringify(goals)){
        wire.cancel();
        throw Error('Bridge disagreement');
      }
      if(!request)return;
      if(active||request.goals.length!==1){
        wire.cancel();
        throw Error('Superseded or ambiguous');
      }
      active=request;
      return request;
    },
    current:request=>wire.current(request),
    cancel:()=>wire.cancel()
  };
}

async function drive({key,desk,runtime,emit,hybrid=false}){
  const output=emit;
  if(hybrid)emit=(event,data)=>output(['done','drained','cutoff'].includes(event)?'voice.'+event:event,data);
  const link=session(),controller=new AbortController(),signal=controller.signal;
  const task_id=randomUUID();
  const voice=spawn('/lab/hfenv/py/bin/python',['-Bu',join(__dirname,'joined_voice.py'),key],
    {stdio:['pipe','pipe','inherit']});
  const closed=once(voice,'close');
  let started,job,drain,stop,errors=0,samples=0,lastFrame=-1;
  function halt(reason){
    if(stop)return;
    stop=reason;
    link.cancel();
    controller.abort(Error(reason));
    emit('cutoff',{reason});
    voice.stdin.end();
  }
  function fail(error){
    if(stop)return;
    errors++;
    emit('failure',{message:error.message.slice(0,140)});
    halt('error');
  }
  voice.stdin.on('error',fail);
  voice.on('error',fail);
  const timer=setTimeout(()=>halt('deadline'),62000);
  const media=setInterval(()=>{
    if(started && !stop && performance.now()-started>=35000)halt('deadline');
  },20);
  const kill=setTimeout(()=>voice.kill('SIGKILL'),69000);
  async function frame(){
    for(let i=0;i<20;i++){
      const current=desk.frame();
      if(current.frame>lastFrame)return current;
      await delay(20,undefined,{signal});
    }
    throw Error('Missing fresh observation');
  }
  async function dispatch({id,name,args},check){
    check();
    const effect=await runtime.dispatch({id,name,args,model,signal,execute:async validated=>{
      check();
      if(name==='type'&&(!validated.text.trim()||validated.text.length>512))throw Error('Invalid text');
      if(name==='switch_app'&&(validated.note?.length??0)>64)throw Error('Invalid note');
      const before=desk.frame();
      emit('submitted',{id,name,task_id,revision:0,frame:before.frame});
      check();
      const result=await desk.issue(name,validated);
      emit('device',{id,name,...result});
      if(name==='type'&&result.status==='saved'&&hash(validated.text)!==result.hash)
        throw Error('Independent hash mismatch');
      lastFrame=desk.frame().frame;
      check();
      return result;
    }});
    check();
    return {action:name,posted:effect.status!=='focus_denied',status:effect.status,
      window_changed:effect.changed,local_change:effect.status==='saved'};
  }
  const lines=createInterface({input:voice.stdout});
  lines.on('line',line=>{
    try{
      const event=JSON.parse(line),{kind,...row}=event;
      if(kind==='drained'){
        drain=row;
        emit('drained',row);
        return;
      }
      if(stop)return;
      const request=link.receive(event);
      if(kind==='start'){
        started=performance.now();
        samples=row.samples;
        emit('start',{profile:row.profile,samples,sha:row.sha,task_id,revision:0});
      }
      if(kind==='first.audio'||kind==='clear')emit(kind,row);
      if(!request)return;
      emit('handoff',{seq:request.seq,goal:request.goals[0],t:row.t});
      job=(async()=>{
        await delay(Math.max(0,started+samples/16-performance.now()),undefined,{signal});
        if(hybrid){
          const transfer={request,current:()=>!signal.aborted&&link.current(request),signal};
          const note=(event,data)=>output(['start','first.audio'].includes(event)?'vision.'+event:event,data);
          const result=await run({arm:'D',audio:Buffer.alloc(0),desk,runtime,note,transfer});
          if(result.stats.errors||!result.finished)throw Error('Vision did not finish');
          halt('vision-closed');
          return;
        }
        await plan({goal:request.goals[0],tools,signal,current:()=>link.current(request),
          dispatch,frame,emit});
        halt('finish');
      })().catch(fail);
    }catch(e){fail(e)}
  });
  try{
    const [code]=await closed;
    if(!stop)halt('closed');
    await job;
    if(code!==0||!drain||drain.sent!==drain.accepted||drain.sent!==drain.seen)errors++;
    emit('done',{errors,code});
    if(errors)process.exitCode=1;
  }finally{
    clearTimeout(timer);clearInterval(media);clearTimeout(kill);
    if(!stop)halt('closed');
  }
}

async function main(){
  const [arm,key]=process.argv.slice(2);
  if(!['C','D'].includes(arm)||!/^input[1-5]$/.test(key)||process.env.AB_ISOLATED!=='yes')
    throw Error('Private joined trial required');
  const {createRuntime}=await import('../../FlagDive/pi/runtime.mjs');
  const zero=performance.now();
  const emit=(event,data)=>console.log(JSON.stringify({event,ms:Math.round((performance.now()-zero)*100)/100,...data}));
  const runtime=createRuntime({plugins:[{id:'private-x11',label:'Desktop',tools:()=>tools}],note:emit});
  const rows=JSON.parse(fs.readFileSync('/lab/desk/source.json'))[Number(key.at(-1))-1];
  const desk=desktop(rows);
  try{
    await desk.ready;
    await drive({key,desk,runtime,emit,hybrid:arm==='D'});
  }finally{await desk.close()}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={session};
