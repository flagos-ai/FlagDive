#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),net=require('node:net'),path=require('node:path');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const {Realtime,model}=require('../FlagDive/solo/realtime.cjs');
const {RTCTransport}=require('../FlagDive/rtc/transport.cjs');
const {tools,action,InputGuard}=require('./actions.cjs');
const {SerialActions}=require('../FlagDive/plugins/computer/serial.cjs');
const revision='55382bfa4b0734debf00c2dde039a44ac342f878';
const content='93a2986d845071e4d61031bb8e1a06905b27562c019f58ae7f82bffb7b06ff24';

async function run(){
  const [code,dir,service,limit='600',track='solo',...rest]=process.argv.slice(2);
  const guest=process.env.FD_GUEST,seconds=Number(limit);
  const owl=track==='owl4b';
  if(!['solo','owl4b'].includes(track)||!dir||!/^(?:A[12]|B[123]|C[12]|D[12]|E[1234])$/.test(code)||!path.isAbsolute(guest||'')||
    !['upstream','patched'].includes(service)||rest.length||!Number.isInteger(seconds)||seconds<5||seconds>600)
    throw Error('Set FD_GUEST and pass task, fresh directory, upstream|patched, seconds (5–600), optional solo|owl4b');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const out=path.resolve(dir);
  fs.mkdirSync(out,{mode:0o700});
  const log=fs.openSync(path.join(out,'events.jsonl'),'wx',0o600);
  const t0=performance.now();
  const note=(type,data={})=>fs.writeSync(log,JSON.stringify({...data,type,ms:Math.round(performance.now()-t0)})+'\n');
  const omni=service==='patched',config={revision,model,track,quiet:omni,service,lang:'en',viewport:[1280,800],
    actions:'mouse+keyboard',input:'screen+audio',hz:10,unit_ms:1000,seconds};
  note('trial',{...config,code,content});
  const abort=new AbortController(),signal=abort.signal;
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>tools(owl)}],note});
  const priv=fs.mkdtempSync('/tmp/fd-arena-'),sock=path.join(priv,'video');
  let surface,voice,rtc,seq=0,pending,shown,done,summary,finish,ended=false,bytes=0,sound=0;
  const host=spawn(guest,["sudo -n -Hu fdtrial sh -c 'cd ~/goal1 && pw/bin/python -Bu host.py "+code+" "+content+"'"],
    {stdio:['pipe','pipe','inherit']});
  const closed=once(host,'close');
  const post=obj=>host.stdin.write(JSON.stringify(obj)+'\n');
  let snapshot;
  function capture(_,frame,active){
    return new Promise((resolve,reject)=>{
      const clear=()=>{snapshot=null;active.removeEventListener('abort',cancel)};
      const cancel=()=>{clear();reject(Error('snapshot cancelled'))};
      active.addEventListener('abort',cancel,{once:true});
      snapshot=msg=>{
        clear();
        if(msg.frame===frame&&msg.png)resolve({frame,png:msg.png});
        else reject(Error('expired frame'));
      };
      post({type:'snapshot',frame});
    });
  }
  const locate=owl?require('../scripts/x11/owl/locate.cjs').createLocator('4b-sglang',null,note,capture):null;
  let terminal=false;
  let guard,lastCall=0,lastAck=0,reminded=false;
  function stop(reason){
    if(ended)return;
    ended=true;
    note('revoked',{reason});
    abort.abort();
    pending?.reject(Error('revoked'));
    surface?.destroy();
    host.stdin.end('{"type":"end"}\n');
    guard=setTimeout(()=>host.kill(),8000);
    voice?.close(reason);
  }
  const server=net.createServer(socket=>{
    if(surface||ended)return socket.destroy();
    surface=socket;
    socket.on('error',()=>stop('video socket error'));
    createInterface({input:socket}).on('line',line=>{
      if(!ended&&line==='next')post({type:'frame'});
    });
  });
  const cancel=()=>stop('operator stop');
  process.once('SIGINT',cancel);
  process.once('SIGTERM',cancel);
  const poll=setInterval(()=>{if(fs.existsSync(path.join(out,'stop')))cancel()},50);
  const deadline=setTimeout(()=>stop('timeout'),(seconds+35)*1000);
  host.stdin.on('error',()=>stop('browser input error'));
  function fresh(){
    return !signal.aborted&&!rtc.lagging&&shown&&performance.now()-shown.captured<600;
  }
  const inputGuard=new InputGuard();
  function refuse(id,name,reason){
    note('input.rejected',{id,name,reason});
    if(!ended&&!terminal)voice.respond(id,{posted:false,status:reason==='repeated_without_change'?reason:'rejected'});
  }
  const serial=new SerialActions({signal,live:true,note,refuse,execute:dispatch,
    snapshot:()=>fresh()?shown:null});
  function onCall(id,name,args){
    lastCall=voice.units;
    serial.enqueue(id,name,args)?.catch(()=>stop('scheduler failed'));
  }
  async function dispatch(id,name,args,generation){
    try{
      const result=await runtime.dispatch({id,name,args,model,signal,execute:async data=>{
        if(!fresh()||finish||pending)throw Error('inactive or stale');
        if(name==='finish'){
          finish=id;
          return {posted:true,action:name};
        }
        let proposed=data;
        if(name==='click'&&locate){
          const ref=shown;
          const found=await locate({target:data.target,stamp:ref.stamp,id,signal});
          if(!found||!fresh()||shown.stamp!==ref.stamp)throw Error('unconfirmed target');
          proposed=found;
        }
        const cmd=action(name,proposed),before=shown;
        if(generation!==serial.generation||!fresh())throw Error('stale action');
        inputGuard.check(cmd,before);
        const n=++seq;
        note('input.request',{id,seq:n,frame:shown.id,...cmd});
        await new Promise((resolve,reject)=>{
          const alarm=setTimeout(()=>stop('input result unknown'),1500);
          pending={seq:n,resolve,reject,alarm};
          post({type:'input',seq:n,...cmd});
        });
        note('input.posted',{id,seq:n});
        const until=performance.now()+550,first=shown.id;
        while(!signal.aborted&&shown.id<first+3&&performance.now()<until)
          await new Promise(resolve=>setTimeout(resolve,15));
        signal.throwIfAborted();
        const changed=fresh()&&shown.id>=first+3?shown.stamp!==before.stamp:undefined;
        inputGuard.record(cmd,before,changed===undefined?null:shown);
        note('input.review',{id,from:before.id,to:shown.id,changed});
        return {posted:true,action:name,point:name==='click'?proposed.point:undefined,status:changed===false?'screen_unchanged':
          changed?'screen_changed':'effect_unknown'};
      }});
      if(!ended&&!terminal)voice.respond(id,result);
    }catch(e){
      refuse(id,name,e.message);
    }
  }
  function connect(msg){
    if(voice)throw Error('duplicate lobby');
    note('lobby',{browser:msg.browser,prompt_sha256:createHash('sha256').update(msg.prompt).digest('hex')});
    voice=new Realtime({scope:'arena',arenaPrompt:msg.prompt,hz:10,omni,quiet:omni,
      tools:runtime.declarations,onCall,
      transport:()=>rtc=new RTCTransport({arena:true,binary:path.join(__dirname,'relay.cjs'),
        doc:sock,image:'arena',note,omni,shown:f=>{shown=f}}),
      emit(type,data){
        note(type,data);
        if(type==='wire'&&data.kind==='response.done'&&data.status==='cancelled')serial.invalidate();
        if(type==='tool.applied')lastAck=voice.units;
        if(type==='unit.done'&&voice.canRemind&&voice.state==='ready'&&!reminded&&!serial.running&&!pending&&!finish&&fresh()&&
            voice.units-Math.max(lastCall,lastAck)>=4&&[...voice.calls.values()].every(v=>v==='applied')){
          reminded=true;
          voice.post({type:'rtc.remind'});
          note('decision.request',{unit:voice.units});
        }
        if(type==='ready')post({type:'listen'});
        if(type==='tool.applied'&&data.id===finish)voice.sealFinish(finish);
      },
      onClose:stats=>{
        summary=stats;
        note('closed',{...stats,bytes,sound});
        stop(stats.errors?'session failed':'session closed');
      }});
    voice.connect();
  }
  function pcm(msg){
    if(voice.state!=='ready')return;
    const samples=voice.samples;
    if(!samples)rtc.start=performance.now();
    if(samples%16000===0){
      const acknowledged=finish&&['applied','unconfirmed'].includes(voice.calls.get(finish));
      if(terminal||samples>=seconds*16000||acknowledged){
        note('input.end',{finish:!!acknowledged,terminal,samples});
        abort.abort();
        voice.end();
        return;
      }
    }
    if(samples%1600===0)voice.sample();
    const chunk=Buffer.from(msg.data,'base64');
    bytes+=chunk.length;
    if(chunk.some(byte=>byte!==0)){
      if(!sound)note('sound.first',{samples});
      ++sound;
    }
    voice.input(chunk);
  }
  function handle(msg){
    if(msg.type==='export'&&ended){
      const entry={task:code,config,report:msg.report};
      fs.writeFileSync(path.join(out,'entry.json'),JSON.stringify(entry),{flag:'wx',mode:0o600});
      note('export',{rounds:msg.report.rounds.length});
      done=true;
    }else if(ended)return;
    else if(msg.type==='lobby')connect(msg);
    else if(msg.type==='terminal'){
      note('operator.cutoff');
      terminal=true;
      abort.abort();
      voice.sealArena();
    }else if(msg.type==='retired'&&pending?.seq===msg.seq){
      clearTimeout(pending.alarm);
      pending.reject(Error('retired'));
      pending=null;
    }else if(msg.type==='snapshot')snapshot?.(msg);
    else if(msg.type==='frame'){
      const packet=Buffer.from(msg.data,'base64');
      const header={app:'Chromium',serial:msg.serial,stamp:msg.digest,bytes:packet.length};
      surface.write(Buffer.concat([Buffer.from(JSON.stringify(header)+'\n'),packet]));
    }else if(msg.type==='pcm')pcm(msg);
    else if(msg.type==='posted'&&pending?.seq===msg.seq){
      clearTimeout(pending.alarm);
      pending.resolve();
      pending=null;
    }else throw Error('invalid host event');
  }
  server.listen(sock);
  try{
    const lines=createInterface({input:host.stdout});
    for await(const line of lines){
      try{handle(JSON.parse(line))}catch(e){note('error',{message:e.message});stop('client failure')}
    }
    const [status]=await closed;
    if(!ended)stop('unexpected host exit');
    const result={code,status,exported:!!done,summary,sound};
    note('result',result);
    console.log(JSON.stringify(result));
    if(status!==0||!done||!summary||summary.errors)process.exitCode=1;
  }finally{
    stop('cleanup');
    clearTimeout(guard);clearTimeout(deadline);clearInterval(poll);
    clearTimeout(pending?.alarm);
    server.close();
    fs.rmSync(priv,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
