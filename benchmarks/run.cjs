#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),net=require('node:net'),path=require('node:path');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const {Realtime,model}=require('../FlagDive/solo/realtime.cjs');
const {RTCTransport}=require('../FlagDive/rtc/transport.cjs');
const {tools,action,DecisionFrames,FrameBoundary,EffectReview,InputGuard,retirePending}=require('../FlagDive/plugins/computer/live-input.cjs');
const {SerialActions,DenialLoop,recoverableDenial}=require('../FlagDive/plugins/computer/serial.cjs');
const {barriers,DecisionGuard}=require('../FlagDive/plugins/computer/guards.cjs');
const revision='55382bfa4b0734debf00c2dde039a44ac342f878';
const content='93a2986d845071e4d61031bb8e1a06905b27562c019f58ae7f82bffb7b06ff24';

async function run(){
  const args=process.argv.slice(2),profile=args[0]==='--profile';
  const [code,dir,service,limit='600',track='solo',...rest]=profile?
    [null,null,args[1],'600',...args.slice(2)]:args;
  const guest=process.env.FD_GUEST,seconds=Number(limit);
  const owl=track==='owl4b';
  const source=process.env.FD_BROWSER_CAPTURE??'browser';
  if(!['browser','display'].includes(source))throw Error('Unsupported browser capture');
  const display=source==='display';
  const sustained=process.env.FD_LIVE_REPEAT_GUARD??'0';
  const recoveryMode=process.env.FD_LIVE_RECOVERY??'inline';
  if(!['inline','boundary'].includes(recoveryMode))throw Error('Invalid recovery mode');
  if(!['0','1'].includes(sustained))throw Error('Invalid repeat guard profile');
  if(process.env.FD_ARENA_POLICY)throw Error('Per-task control selection is disabled. Remove FD_ARENA_POLICY.');
  const policy='uniform';
  const assignment=dir&&/^(?:A[12]|B[123]|C[12]|D[12]|E[1234])$/.test(code)&&path.isAbsolute(guest||'');
  if(!['solo','owl4b'].includes(track)||(!profile&&!assignment)||
    !['upstream','patched'].includes(service)||rest.length||!Number.isInteger(seconds)||seconds<5||seconds>600)
    throw Error('Set FD_GUEST and pass task, fresh directory, upstream|patched, seconds (5–600), optional solo|owl4b');
  const controls=tools(owl);
  const operatorHash=createHash('sha256').update(fs.readFileSync(path.join(__dirname,'host.py'))).digest('hex');
  const viewHash=display?createHash('sha256').update(fs.readFileSync(path.join(__dirname,'private_view.py'))).digest('hex'):null;
  const policyHash=createHash('sha256').update(JSON.stringify(controls));
  const controls_sha256=policyHash.copy().digest('hex');
  policyHash.update(JSON.stringify([source,viewHash]));
  policyHash.update(sustained).update(recoveryMode);
  for(const src of [__filename,require.resolve('../FlagDive/solo/realtime.cjs'),
      require.resolve('../FlagDive/gateway.cjs'),require.resolve('../FlagDive/duplex.cjs'),
      ...(owl?[require.resolve('../scripts/x11/owl/locate.cjs')]:[]),
      path.join(__dirname,'../package-lock.json'),path.join(__dirname,'arena.py'),
      require.resolve('../FlagDive/rtc/transport.cjs'),require.resolve('../FlagDive/rtc/peer.py'),
      require.resolve('./relay.cjs'),
      require.resolve('../third_party/desktop-feedback/history.cjs'),
      require.resolve('../third_party/desktop-feedback/stream.cjs'),
      require.resolve('../third_party/desktop-feedback/guard.cjs'),
      require.resolve('../FlagDive/plugins/computer/guards.cjs'),
      require.resolve('../FlagDive/solo/omni.cjs'),require.resolve('../FlagDive/plugins/computer/live-input.cjs'),
      require.resolve('../FlagDive/plugins/computer/key-name.cjs'),
      require.resolve('../FlagDive/plugins/computer/serial.cjs'),require.resolve('../FlagDive/pi/runtime.mjs'),
      path.join(__dirname,'host.py')])policyHash.update(fs.readFileSync(src));
  const actor_sha256=policyHash.digest('hex');
  const omni=service==='patched',config={revision,model,track,policy,actor_sha256,quiet:omni,service,source,lang:'en',viewport:[1280,800],
    sustained:sustained==='1',recoveryMode,
    model_size:omni?[1280,800]:[1024,640],
    actions:'mouse+keyboard',input:'screen+audio',hz:10,unit_ms:1000,seconds};
  if(profile)return console.log(JSON.stringify({config,content,controls_sha256}));
  const expected=process.env.FD_ARENA_ACTOR;
  if(expected!==undefined&&actor_sha256!==expected)throw Error('Arena actor changed');
  const {createRuntime}=await import('../FlagDive/pi/runtime.mjs');
  const out=path.resolve(dir);
  fs.mkdirSync(out,{mode:0o700});
  const log=fs.openSync(path.join(out,'events.jsonl'),'wx',0o600);
  const t0=performance.now();
  const note=(type,data={})=>fs.writeSync(log,JSON.stringify({...data,type,ms:Math.round(performance.now()-t0)})+'\n');
  note('trial',{...config,code,content});
  const abort=new AbortController(),signal=abort.signal;
  // Bind tools before the operator starts or supplies any instructions.
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>controls}],note});
  const registered=createHash('sha256').update(JSON.stringify(runtime.declarations)).digest('hex');
  if(registered!==controls_sha256)throw Error('Runtime changed the live controls');
  note('controls',{tools:runtime.declarations.map(t=>t.name),sha256:registered});
  const priv=fs.mkdtempSync('/tmp/fd-arena-'),sock=path.join(priv,'video');
  let surface,voice,rtc,seq=0,pending,shown,done,summary,finish,ended=false,bytes=0,sound=0;
  const launch=display?'xvfb-run -a -s "-screen 0 1600x1000x24 -nolisten tcp" ':'';
  const host=spawn(guest,["sudo -n -Hu fdtrial sh -c 'cd ~/goal1 && "+launch+"pw/bin/python -Bu host.py "+code+" "+content+(display?" display":"")+"'"],
    {stdio:['pipe','pipe','inherit']});
  const closed=once(host,'close');
  const post=obj=>host.stdin.write(JSON.stringify(obj)+'\n');
  function release(){
    if(!ended&&host.stdin.writable)post({type:'release'});
  }
  let snapshot;
  function capture(_,frame,active,sourceJPEG){
    return new Promise((resolve,reject)=>{
      const clear=()=>{snapshot=null;active.removeEventListener('abort',cancel)};
      const cancel=()=>{clear();reject(Error('snapshot cancelled'))};
      active.addEventListener('abort',cancel,{once:true});
      snapshot=msg=>{
        clear();
        if(msg.frame===frame&&(msg.png||msg.jpeg))resolve({frame,png:msg.png,jpeg:msg.jpeg});
        else reject(Error('expired frame'));
      };
      post({type:'snapshot',frame,sourceJPEG});
    });
  }
  const locate=owl?require('../scripts/x11/owl/locate.cjs').createLocator('4b-sglang',null,note,capture):null;
  let terminal=false,cutoff;
  const issued=new Set();
  let settle,guard,lastCall=0,lastAck=0;
  function closeHost(){
    clearInterval(settle);
    if(host.stdin.writableEnded)return;
    host.stdin.end('{"type":"end"}\n');
    guard=setTimeout(()=>host.kill(),8000);
  }
  function stop(reason){
    if(ended)return;
    ended=true;
    note('revoked',{reason});
    abort.abort();
    pending?.reject(Error('revoked'));
    surface?.destroy();
    if(reason==='session closed'&&finish&&!terminal&&seq&&voice.samples<seconds*16000){
      note('operator.settle');
      const until=rtc.start+seconds*1000;
      settle=setInterval(()=>{
        if(performance.now()>=until)closeHost();
        else post({type:'settle'});
      },500);
    }else closeHost();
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
  const cancel=()=>ended?closeHost():stop('operator stop');
  process.once('SIGINT',cancel);
  process.once('SIGTERM',cancel);
  const stopped=()=>fs.existsSync(path.join(out,'stop'))||(!!expected&&fs.existsSync(path.join(out,'../stop')));
  const poll=setInterval(()=>{if(stopped())cancel()},50);
  const deadline=setTimeout(()=>ended?closeHost():stop('timeout'),(seconds+35)*1000);
  host.stdin.on('error',()=>stop('browser input error'));
  function fresh(){
    return !signal.aborted&&!rtc.lagging&&shown&&performance.now()-shown.captured<600;
  }
  const inputGuard=new InputGuard({sustained:config.sustained}),denials=new DenialLoop(),decisions=new DecisionGuard();
  const views=new DecisionFrames();
  let captureSerial=-1,review,draining,recovery;
  function refuse(id,name,reason,generation=serial.generation,hint){
    note('input.rejected',{id,name,reason});
    if(ended||terminal)return;
    const status=recoverableDenial(reason)||['await_fresh_view','expired_input','conflicting_actions',
      'verify_after_rejected_input'].includes(reason)?reason:'rejected';
    if(voice.respond(id,{posted:false,status,review:hint?.review})&&generation===serial.generation){
      decisions.rejected(generation,name==='finish'?undefined:id,voice.units);
      if(hint)note('decision.review',{id,unit:voice.units,owner:hint.owner});
    }
  }
  const serial=new SerialActions({signal,live:true,note,refuse,execute:dispatch,
    snapshot:()=>fresh()?shown:null});
  function invalidate(){
    // Transport catch-up can precede the model's first post-gap image.
    recovery=new FrameBoundary(captureSerial);
    views.reset();
    denials.reset();
    inputGuard.resetSeries();
    decisions.resetSeries();
    serial.invalidate();
    release();
  }
  function unseen(unit,checkEffect){
    const missing=b=>b&&!b.covered(unit,voice.stack,voice.accepted);
    return missing(recovery)||(checkEffect&&review&&!review.effectCovered(unit,voice.stack,voice.accepted));
  }
  function state(generation){
    return {closed:ended||terminal||signal.aborted||finish||voice.state!=='ready',
      retired:generation!==serial.generation,pending:!!pending,fresh:fresh()};
  }
  function onCall(id,name,args){
    lastCall=voice.units;
    // Freeze the model's horizon before Pi yields to a later media unit.
    const decision=views.bind(voice,shown);
    if(name!=='release'&&(!decision||unseen(voice.units,name==='finish')))
      return refuse(id,name,'await_fresh_view');
    const started=serial.enqueue(id,name,args,voice.finishReview?.batch,decision);
    if(started)draining=started.catch(()=>stop('scheduler failed'));
  }
  async function dispatch(id,name,args,generation,batch,origin,decision){
    try{
      const preflight=()=>barriers({...state(generation),batch,release:name==='release'});
      const result=await runtime.dispatch({id,name,args,model,signal,preflight,execute:async(data,_,authorize)=>{
        if(!origin&&name!=='release')throw Error('await_fresh_view');
        if(name==='finish'){
          release();
          if(voice.canRemind&&decisions.reviewFinish(generation)){
            recovery=new FrameBoundary(captureSerial);
            note('finish.review',{id,unit:voice.units,through:captureSerial});
            throw Error('verify_after_rejected_input');
          }
          finish=id;
          return {posted:true,action:name};
        }
        let proposed=data,reference;
        if(name==='click'&&locate){
          const ref=origin;
          const found=await locate({target:data.target,stamp:ref.stamp,id,signal});
          authorize();
          if(!found)throw Error('unconfirmed target');
          if(performance.now()-ref.captured>1200)throw Error('expired_target');
          reference=ref.stamp;
          proposed=found;
        }
        const cmd=action(name,proposed),before=shown;
        inputGuard.check(cmd,before);
        const n=++seq;
        const observed=origin?.serial;
        note('input.request',{id,seq:n,frame:before.id,observed,decision,...cmd});
        const through=await new Promise((resolve,reject)=>{
          const alarm=setTimeout(()=>stop('input result unknown'),1500);
          pending={seq:n,id,resolve,reject,alarm};
          post({type:'input',seq:n,...cmd,reference,observed,basis:decision?.serial});
        });
        issued.add(id);
        denials.reset();
        inputGuard.posted(cmd);
        note('input.posted',{id,seq:n,through});
        review=new EffectReview(before,through);
        const until=performance.now()+550;
        while(!signal.aborted&&generation===serial.generation&&review.changed===undefined&&performance.now()<until)
          await new Promise(resolve=>setTimeout(resolve,15));
        signal.throwIfAborted();
        const changed=fresh()&&generation===serial.generation?review.changed:undefined;
        inputGuard.record(cmd,before,changed===undefined?null:shown,changed);
        note('input.review',{id,from:before.id,to:review.effectFrame??shown.id,changed,
          first_slot:review.first,effect_slot:review.effectSlot});
        const hint=voice.canRemind&&decisions.effect(id,cmd,voice.units,changed,before,shown);
        return {posted:true,action:name,point:name==='click'?proposed.point:undefined,status:changed===false?'screen_unchanged':
          changed?'screen_changed':'effect_unknown',...(hint?{review:hint}:{})};
      }});
      if(!ended&&!terminal){
        if(generation===serial.generation)decisions.posted();
        voice.respond(id,result);
      }
    }catch(e){
      if(issued.has(id))note('review.retired',{id,name});
      else if(pending?.id===id){
        // The host may have received this request before disconnecting.
        // Neither a negative ACK nor an automatic retry is justified.
        note('input.unknown',{id,name,seq:pending.seq});
        stop('input result unknown');
      }
      else{
        let hint;
        if(voice.canRemind&&decisions.canRetry&&generation===serial.generation&&!ended&&!terminal&&
          denials.rejected(id,name,args,e.message,voice.units,serial.queue[0])&&recoveryMode==='inline'){
          // A fresh refusal can carry the advisory even when a stream of
          // proposals leaves no idle gap between negative receipts.
          hint=decisions.request(generation,{cycle:true,receipt:true,id},()=>({
            ...state(generation),batch,unseen:unseen(voice.units-1,true)
          }));
        }
        refuse(id,name,e.message,generation,hint);
      }
    }
  }
  function connect(msg){
    if(stopped())return cancel();
    if(voice)throw Error('duplicate lobby');
    if(msg.protocol!==(display?6:5)||msg.operator_hash!==operatorHash||(msg.view_hash??null)!==viewHash)
      throw Error('input operator revision mismatch');
    note('lobby',{browser:msg.browser,prompt_sha256:createHash('sha256').update(msg.prompt).digest('hex')});
    voice=new Realtime({scope:'live-input',taskPrompt:msg.prompt,hz:10,omni,quiet:omni,
      finishVisible:()=>!!fresh()&&!!views.bind(voice,shown)&&!unseen(voice.units,true),
      tools:runtime.declarations,onCall,
      transport:()=>rtc=new RTCTransport({arena:true,binary:path.join(__dirname,'relay.cjs'),
        doc:sock,image:'arena',omni,shown:(f,slot)=>{
          shown=f;
          views.observe(f,slot);
          inputGuard.observe(f);
          review?.observe(f,slot);
          recovery?.observe(f,slot);
        },note:(type,data)=>{
          if(type==='frame'&&String(data.model_size)!==String(config.model_size))throw Error('unexpected model input size');
          if(type==='rtc.gap'||type==='rtc.backpressure'){voice.finishReview?.invalidate();invalidate()}
          note(type,data);
        }}),
      emit(type,data){
        note(type,data);
        if(type==='input.rejected'){
          lastCall=voice.units;
          if(data.reason!=='stale')decisions.rejected(serial.generation);
        }
        if(type==='wire'&&data.kind==='response.done'&&data.status==='cancelled'){
          const previous=serial.generation;
          invalidate();
          decisions.responseEnded(previous,serial.generation);
        }
        if(type==='tool.applied'){
          lastAck=voice.units;
          decisions.consumed(data.id,voice.units,data.unit_id);
          denials.consumed(data.id,voice.units,data.unit_id);
        }
        // ACKs arrive before proposals in the same output unit. Never
        // request a retry in the middle of an already generated batch.
        const cycle=type==='unit.done'&&denials.atBoundary(data.index,data.unit_id);
        const idle=type==='unit.done'&&voice.units-Math.max(lastCall,lastAck)>=4;
        if((cycle||idle)&&voice.canRemind){
          const deniedOnly=recoveryMode==='boundary'&&cycle&&decisions.canRetry&&
            denials.onlyDeniedRepeats(data.index,data.unit_id,voice.calls);
          const hint=decisions.request(serial.generation,{idle,cycle},()=>({
            ...state(serial.generation),
            pending:!!pending||serial.running||(!deniedOnly&&[...voice.calls.values()].some(v=>v!=='applied')),
            unseen:unseen(voice.units-1,true)
          }));
          if(hint){
            lastCall=voice.units;
            voice.post({type:hint.type});
            note('decision.request',{unit:voice.units,retry:hint.retry,cycle,owner:hint.owner,deniedOnly});
          }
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
  function revoke(){
    if(cutoff!==undefined)return;
    release();
    cutoff=voice.samples;
    voice.sealInputs();
    abort.abort();
    retirePending(voice,issued,pending?.id);
  }
  function pcm(msg){
    if(voice.state!=='ready')return;
    const samples=voice.samples;
    if(!samples)rtc.start=performance.now();
    if(samples%16000===0){
      const acknowledged=finish&&['applied','unconfirmed'].includes(voice.calls.get(finish));
      if(terminal||samples>=seconds*16000||acknowledged){
        revoke();
        if(!voice.receipts||samples-cutoff>=16000||[...voice.calls.values()].every(s=>s==='applied')){
          note('input.end',{finish:!!acknowledged,terminal,samples});
          voice.end();
          return;
        }
        note('receipt.grace',{samples});
      }
    }
    if(msg.seq!==samples/320||!Number.isSafeInteger(msg.read_us)||msg.read_us<0)
      throw Error('PCM sequence or clock mismatch');
    if(samples%1600===0){
      note('source.pcm',{index:samples/1600,read_us:msg.read_us});
      voice.sample();
    }
    const chunk=Buffer.from(msg.data,'base64');
    bytes+=chunk.length;
    if(chunk.some(byte=>byte!==0)){
      if(!sound)note('sound.first',{samples});
      ++sound;
    }
    voice.input(chunk);
  }
  function handle(msg){
    if(msg.type==='settled'&&ended&&msg.visible){
      note('operator.settled');
      closeHost();
    }else if(msg.type==='export'&&ended){
      const entry={task:code,config,report:msg.report};
      fs.writeFileSync(path.join(out,'entry.json'),JSON.stringify(entry),{flag:'wx',mode:0o600});
      note('export',{rounds:msg.report.rounds.length});
      done=true;
    }else if(ended)return;
    else if(msg.type==='lobby')connect(msg);
    else if(msg.type==='terminal'){
      note('operator.cutoff');
      terminal=true;
      if(voice.state==='ready')revoke();
    }else if(msg.type==='released'){
      note('input.released',{reason:msg.reason});
    }else if((msg.type==='blocked'||msg.type==='retired')&&pending?.seq===msg.seq){
      clearTimeout(pending.alarm);
      // Cancellation can mask this explicit disposition inside Pi.
      note('input.withheld',{id:pending.id,seq:msg.seq});
      pending.reject(Error(msg.type==='retired'?'retired':msg.reason));
      pending=null;
      if(msg.type==='blocked'&&msg.reason==='expired_input')invalidate();
    }else if(msg.type==='snapshot')snapshot?.(msg);
    else if(msg.type==='frame'){
      if(msg.serial!==captureSerial+1||!Number.isSafeInteger(msg.ready_us)||msg.ready_us<0)
        throw Error('capture sequence or clock mismatch');
      captureSerial=msg.serial;
      note('source.image',{serial:msg.serial,ready_us:msg.ready_us});
      const packet=Buffer.from(msg.data,'base64');
      const header={app:'Chromium',serial:msg.serial,stamp:msg.digest,bytes:packet.length};
      surface.write(Buffer.concat([Buffer.from(JSON.stringify(header)+'\n'),packet]));
    }else if(msg.type==='pcm')pcm(msg);
    else if(msg.type==='interrupted'&&pending?.seq===msg.seq){
      clearTimeout(pending.alarm);
      note('input.interrupted',{id:pending.id,seq:msg.seq});
      // Keep the ID for the unknown-disposition path.
      stop('input result unknown');
    }else if(msg.type==='posted'&&pending?.seq===msg.seq){
      // Intermediate images precede this receipt. Only later serials
      // are eligible for review, even on delayed RTC delivery.
      if(msg.through!==captureSerial)throw Error('input capture boundary mismatch');
      if(msg.verified)note('target.review',{seq:msg.seq,status:msg.verified});
      clearTimeout(pending.alarm);
      pending.resolve(captureSerial);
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
    // A terminal log row must follow Pi's final disposition, even on error.
    await draining;
    const result={code,status,exported:!!done,summary,sound};
    note('result',result);
    console.log(JSON.stringify(result));
    if(status!==0||!done||!summary||summary.errors)process.exitCode=1;
  }finally{
    stop('cleanup');
    clearInterval(settle);clearTimeout(guard);clearTimeout(deadline);clearInterval(poll);
    clearTimeout(pending?.alarm);
    server.close();
    fs.rmSync(priv,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
