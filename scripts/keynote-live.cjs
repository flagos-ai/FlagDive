#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {parseArgs}=require('node:util');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {setTimeout:delay}=require('node:timers/promises');
const {createHash}=require('node:crypto');
const {gateway}=require('../FlagDive/gateway.cjs');
const {Listener}=require('../FlagDive/intent.cjs');
const {SpeechGate,Generations}=require('../FlagDive/solo/turns.cjs');
const {session}=require('../FlagDive/solo/interactive.cjs');
const {TurnLink}=require('../FlagDive/rtc/turn-link.cjs');
const {wavPCM}=require('../FlagDive/solo/presentation.cjs');
const {model}=require('../FlagDive/solo/realtime.cjs');
const live=require('../FlagDive/plugins/keynote/live.cjs');
const binary=name=>path.resolve(__dirname,'../.build',name);

function child(name,args,onLine,onError){
  const proc=spawn(binary(name),args,{stdio:['pipe','pipe','inherit']});
  let ended=false;
  const fail=()=>{if(!ended)onError(name+' unavailable')};
  proc.once('error',fail);proc.once('exit',fail);proc.stdin.on('error',fail);
  createInterface({input:proc.stdout}).on('line',line=>{
    try{onLine(line)}catch{fail()}
  });
  return {
    send(data){if(!ended&&proc.stdin.writable)proc.stdin.write(JSON.stringify(data)+'\n')},
    end(){ended=true;proc.stdin.end()}
  };
}
async function main(){
  const {values:opt}=parseArgs({options:{
    out:{type:'string'},mic:{type:'boolean'},wav:{type:'string'},interrupt:{type:'string',multiple:true,default:[]},
    'plan-pages':{type:'string'},'after-page':{type:'string',multiple:true,default:[]},
    at:{type:'string',default:'edit.readback'},play:{type:'boolean'},snapshots:{type:'boolean'},
    reopen:{type:'boolean'},fullscreen:{type:'boolean'},compose:{type:'boolean'},single:{type:'boolean'},
    'first-text':{type:'string'},'revision-text':{type:'string',multiple:true,default:[]},term:{type:'string',multiple:true},waves:{type:'boolean'},
    'side-wav':{type:'string'},'side-after':{type:'string'},cover:{type:'boolean'}
  }});
  const planned=opt['plan-pages']!==undefined;
  const count=Number(opt['plan-pages']),after=opt['after-page'].map(Number);
  if(planned){
    if(!Number.isInteger(count)||count<2||count>8||opt.cover||opt.single||opt.compose||opt.term||
       after.length!==opt.interrupt.length||opt.at!=='edit.readback'||after.length>5||
       after.some((n,i)=>!Number.isInteger(n)||n<1||n>=count||(i>0&&n<=after[i-1])))
      throw Error('Use --plan-pages N and an increasing --after-page for each interruption');
  }else if(after.length||opt.interrupt.length>1)throw Error('Multiple interruptions require --plan-pages');
  const plan=planned?require('../FlagDive/plugins/keynote/resume.cjs').createPlan({count}):null;
  if(opt.cover&&!opt.single||(opt['first-text']||opt['revision-text'].length||opt.term)&&(!(opt.single||plan)||!opt.wav)||
    opt['revision-text'].length>opt.interrupt.length||!opt.out||opt.single&&opt.compose||Boolean(opt.mic)===Boolean(opt.wav)||opt.mic&&opt.interrupt.length||
    !['edit.readback','playback','edit.request'].includes(opt.at))
    throw Error('Use --out NEW_DIR and either --mic or --wav FILE [--interrupt FILE] [--play]');
  const sideAfter=Number(opt['side-after']);
  const side=opt['side-wav']&&wavPCM(fs.readFileSync(opt['side-wav']));
  if((side||opt['side-after'])&&(!side||!planned||opt.mic||!Number.isInteger(sideAfter)||
     sideAfter<1||sideAfter>=count||after.includes(sideAfter)||!side.length||side.length>32000*8))
    throw Error('Provide a short interjection on a separate page of a replay');
  gateway();
  const pi=await import('../FlagDive/pi/runtime.mjs');
  const base=await pi.loadPlugin('keynote');
  const clips=[opt.wav,...opt.interrupt].filter(Boolean).map(name=>wavPCM(fs.readFileSync(name)));
  process.umask(0o077);
  fs.mkdirSync(opt.out,{recursive:true});
  const dir=fs.realpathSync(opt.out);
  if(fs.readdirSync(dir).length)throw Error('Use an empty directory');
  const log=fs.openSync(path.join(dir,'events.jsonl'),'wx');
  const terminal=new AbortController(),turns=new Generations();
  let current,bar,io,recognizer,finished,why,error,hasSpeech=false,
      clipIndex=0,started=false,feedAt,staging=[],tick=0,pending=[],voiceTime=0,micFrames=0,playing=false;
  // A short, explicitly referenced recording can be heard locally while
  // Keynote opens. Leave room for VAD silence inside the existing 6.4s FIFO.
  const earlyClip=!!opt['first-text']&&clips[0]?.length<=4*32000;
  let connected=false;
  const driver=base.createDriver(dir,note,terminal.signal);
  driver.waves=!!(opt.waves||opt.cover);
  const transcript=()=>turns.id===0?opt['first-text']:turns.id===clipIndex?opt['revision-text'][turns.id-1]:undefined;
  driver.snapshots=opt.snapshots;driver.snapshotId=0;
  const result=Promise.withResolvers();
  let lastVoice=0,sentVoice=0,requiredUnit=0;
  let sideTick,sideDone=false,neutral=false,admissionStart,hypothesis;
  const host={
    ...(side?{batch:(await import('../FlagDive/pi/live-window.mjs')).runWindowBatch}:{}),
    pages:[],preview:{active:false},
    playbackEnabled:!!(opt.play||opt.mic),
    link:new TurnLink({driver,note}),
    referenced:()=>!!transcript()&&!!opt.wav,
    ended:()=>!!opt.wav&&tick*640>=clips[clipIndex].length,
    waitLimit:opt.mic?Infinity:opt.compose||planned?28:18,
    stopping:()=>finished,
    permitted:units=>hasSpeech&&!finished&&!gate.listening&&voiceTime>=700&&
      lastVoice>0&&sentVoice===lastVoice&&units>=requiredUnit,
    limits:()=>{
      if(plan)note('scope.checked',{...gate.limits});
      return gate.limits;
    },
    arm:()=>{gate.armed=true},
    ready(){
      if(!connected){
        connected=true;
        if(!started){started=true;feedAt=performance.now()+900}
        // Rebase only if preconnect paused the clock. Never insert a gap
        // inside a clip that is still being fed to the local recognizer.
        else if(earlyClip&&tick*640>=clips[0].length+22*640)
          feedAt=performance.now()+pending.length*20;
      }
      bar?.send({mode:'listening',label:turns.id?'继续听取新指令':'正在听 · 当前窗口'});
    }
  };
  const floor=side?require('../FlagDive/solo/speech-floor.cjs').speechFloor({note,
    interrupt:onset=>pause('speech',onset),
    progress(){
      neutral=true;
      gate.armed=true;
      const confirmed=host.pages.length;
      note('progress.local',{confirmed,count});
      bar.send({label:'已核验 '+confirmed+' / '+count+' 页',mode:'acting'});
    }
  }):null;
  host.floor=floor;
  const gate=new SpeechGate({pause(reason,onset){
    if(!floor)return pause(reason,onset);
    admissionStart=micFrames;
    floor.begin(onset);flush();
    neutral=false;hypothesis=null;listen();
    for(const frame of staging.slice(-6))recognizer.input(frame.buf);
  },finish:stop,change:()=>{if(!finished&&!turns.id)current?.preview()}});
  function note(type,data={}){
    const e={unix_ms:Date.now(),generation:turns.id,...data,type};
    fs.writeSync(log,JSON.stringify(e)+'\n');
    if(['speech.start','speech.end','ready','interrupt','audio.flushed','voice_stop','preview.readback',
        'preview.visible','preview.failure','edit.request','edit.readback','edit.failure','export.verified',
        'failure','turn.done','reconcile','result'].includes(type))console.log(JSON.stringify(e));
    if(finished||e.generation!==turns.id)return;
    const label=({'preview.request':'显示标题框','preview.readback':'标题框已显示 · 继续听取',
      'edit.request':data.kind==='replace'?'修改当前页文本':'正在编辑第 '+(data.index+1)+' 页',
      'edit.readback':'核对第 '+(data.index+1)+' 页','save.request':'保存原稿','export.request':'导出可编辑 PPTX',
      'export.verified':'导出已核验','speech.end':'等待模型操作','ready':'实时窗口已连接',
      'edit.failure':'操作未通过校验','tool.wait':'未收到新操作 · 可改口',
      'frame.wait':'等候窗口画面','frame.recovered':'已重新核对窗口'})[type];
    if(label)bar?.send({label,mode:type==='ready'||type==='preview.readback'?'listening':'acting'});
    if(side&&sideTick===undefined&&!sideDone&&type==='edit.readback'&&data.ok&&
       data.kind==='insert'&&data.index+1===sideAfter)sideTick=0;
    if(type===opt.at&&clips[clipIndex+1]&&turns.id===clipIndex&&
       (!plan||(data.kind==='insert'&&data.ok&&data.index+1===after[clipIndex]))){
      clipIndex++;
      feedAt=performance.now()+(type==='playback'?180:20);
      tick=0;
    }
  }
  function listen(){
    recognizer?.close();
    recognizer=new Listener((kind)=>{
      if(kind==='intent_unavailable')stop('语音识别不可用',true);
    },binary('LocalSpeech'),(raw,end)=>{
      if(finished)return;
      note('asr',{text:raw,end});
      if(!transcript())bar?.send({transcript:raw});
      if(floor?.held){hypothesis={raw,end};floor.hear(raw)}
      else if(!neutral)gate.hypothesis(raw,end);
    });
    recognizer.begin();
  }
  function flush(){
    io?.send({flush:turns.id});
    playing=false;
  }
  function stop(reason,failed=false){
    if(finished)return;
    finished=true;
    why=reason;if(failed)error=reason;
    note(reason==='voice_stop'?'voice_stop':'stop',{reason});
    turns.next(reason);flush();
    floor?.discard();
    terminal.abort(Error(reason));
    bar?.send({label:failed?'执行失败':'已停止',mode:failed?'error':'paused'});
    if(!current)result.resolve({});
  }
  function pause(reason,onset=Date.now()){
    if(finished||!current)return;
    const prev=turns.id;
    turns.next(reason);flush();
    note('interrupt',{reason,onset_ms:onset,old:prev,blocked_ms:Date.now()-onset});
    bar?.send({label:'旧操作已暂停 · 正在听',mode:'paused',transcript:''});
    if(host.exported||prev>=5){stop('已导出或达到改口次数上限');return}
    pending=reason==='speech'?(floor?staging.filter(p=>p.seq>admissionStart-7):staging.slice(-8)):[];
    neutral=false;floor?.discard();
    lastVoice=sentVoice=requiredUnit=0;
    gate.reset();voiceTime=0;hasSpeech=reason==='speech';
    if(floor&&reason==='speech'){
      // The live recognizer already owns the audio from the admission hold.
      // Do not burst a second copy of its PCM into a newly opened pipe.
      if(hypothesis)gate.hypothesis(hypothesis.raw,hypothesis.end);
    }else{
      listen();
      for(const frame of pending)recognizer.input(frame.buf);
    }
  }
  function audioFrame(buf){
    if(finished||!started)return;
    const generation=turns.id;
    const level=gate.input(buf,Date.now());
    if(turns.id!==generation)gate.input(buf,Date.now());
    if(gate.listening)hasSpeech=true;
    const packet={buf,seq:micFrames+1,voiced:gate.listening};
    if(packet.voiced)lastVoice=packet.seq;
    staging.push(packet);
    if(staging.length>(floor?180:12))staging.shift();
    recognizer.input(buf);voiceTime+=20;
    if(++micFrames%3===0)bar?.send({level});
    pending.push(packet);
    floor?.tick(gate.listening);
    if(pending.length>320)stop('音频等待超过上限',true);
  }

  function begin(){
    const gen=turns.id;
    note('turn.start',{generation:gen,pages:host.pages.length});
    const hint=transcript()||'',terms=gen?[]:opt.term||[];
    const plugin=plan?plan.plugin(host.pages,{generation:gen,hint}):live.livePlugin(host.pages,{compose:!!opt.compose&&!gen,single:!!opt.single,cover:!!opt.cover,hint,terms});
    if(hint||terms.length){
      note('input.reference',{hint,terms});
      bar?.send({transcript:hint?'文字指令 · '+hint:'专名 · '+terms.join('，')});
    }
    note('tools',{declarations:plugin.tools()});
    current=session({host,plugin,pi,gen,signal:turns.current.signal,driver,note,
      source:i=>{
        // Pre-roll while the decoder acquires the first live frames. Never
        // replay the initial clip on the next generation.
        if(!gen&&earlyClip&&i<45){
          if(!i)note('media.start',{pending_ms:pending.length*20,warmup_ms:900});
          return Buffer.alloc(640);
        }
        const next=pending.shift();
        if(next?.seq===1)note('speech.forward',{sample:i*320});
        if(next?.voiced){sentVoice=next.seq;requiredUnit=Math.floor(i/50)+1}
        if(i===0)note('media.start',{pending_ms:pending.length*20});
        return next?.buf||Buffer.alloc(640);
      },
      play(delta,generation){
        if(!io||finished||generation!==turns.id||!delta||!hasSpeech||gate.listening)return;
        const audible=Buffer.from(delta,'base64').some((b,i)=>i%2&&(b>1&&b<254));
        if(!playing&&!audible)return;
        if(!playing){
          playing=true;note('playback',{bytes:Buffer.byteLength(delta,'base64')});
          host.arm();
        }
        io.send({play:delta,generation});
        return audible;
      },
      done:turn=>closeTurn(turn).catch(e=>{stop(e.message,true);result.resolve({})})});
  }
  async function closeTurn(turn){
    note('turn.done',turn);
    current=null;
    if(finished)return result.resolve(turn);
    if(!turn.interrupted){
      if(!turn.receipt||turn.failed)error=turn.failed||'没有通过核验的导出';
      finished=true;result.resolve(turn);return;
    }
    if(driver.uncertain||fs.existsSync(driver.output))throw Error('上一次操作未完成核验，请接管检查文稿');
    const [window,match]=await Promise.all([
      driver.check(),!host.pages.length||driver.matches(host.pages)
    ]);
    note('reconcile',{match,window_id:window.window_id,pages:host.pages.length});
    if(!match)throw Error('已写内容发生变化，交还控制');
    if(!finished&&driver.snapshots&&host.pages.length)await driver.snapshot(driver.snapshotId++);
    if(!finished)begin();
  }
  let interval,deadline;
  try{
    note('input',{model,harness:'pi',m4:false,mic:!!opt.mic,planPages:plan?count:undefined,compose:!!opt.compose,single:!!opt.single,cover:!!opt.cover,
      clips:clips.map(b=>({duration_ms:b.length/32,pcm_sha256:createHash('sha256').update(b).digest('hex')}))});
    bar=child('VoiceBar',[],line=>{
      if(line==='pause')current?pause('pause'):stop('pause');
      else if(line==='takeover'||line==='stop')stop(line);
    },e=>stop(e,true));
    bar.send({label:'正在新建 Keynote 文稿',mode:'acting'});
    if(earlyClip){
      listen();
      started=true;
      feedAt=performance.now();
    }
    process.once('SIGINT',()=>stop('signal'));process.once('SIGTERM',()=>stop('signal'));
    interval=setInterval(()=>{
      if(finished)return;
      if(fs.existsSync(path.join(dir,'stop')))return stop('stop');
      if(opt.mic||!started||performance.now()<feedAt)return;
      if(!connected&&earlyClip&&tick*640>=clips[0].length+22*640)return;
      feedAt+=20;
      const clip=clips[clipIndex],offset=640*tick++;
      const frame=Buffer.alloc(640);
      if(!offset)note('speech.start',{clip:clipIndex});
      if(offset<clip.length){
        clip.copy(frame,0,offset,offset+640);
        if(offset+640>=clip.length)note('speech.end',{clip:clipIndex});
      }
      if(sideTick!==undefined){
        if(offset<clip.length)return stop('Overlapping input clips',true);
        const pos=sideTick++*640;
        if(!pos)note('side.start',{after:sideAfter,duration_ms:side.length/32,
          pcm_sha256:createHash('sha256').update(side).digest('hex')});
        side.copy(frame,0,pos,pos+640);
        if(pos+640>=side.length){sideTick=undefined;sideDone=true;note('side.end')}
      }
      audioFrame(frame);
    },5);
    host.link.preconnect();
    note('window',await driver.prepare(opt.fullscreen));
    if(finished||fs.existsSync(path.join(dir,'stop')))throw Error('任务已取消');
    bar.send({label:'连接 MiniCPM-o 5.5',mode:'listening'});
    if(opt.play||opt.mic)io=child('VoiceIO',opt.mic?['--mic']:[],line=>{
      const m=JSON.parse(line);
      if(m.type==='error')stop(m.message,true);
      else if(m.type==='audio')audioFrame(Buffer.from(m.pcm,'base64'));
      else note('audio.'+m.type,m);
    },e=>stop(e,true));
    if(!recognizer)listen();
    deadline=setTimeout(()=>stop('会话超时',true),planned?108000:opt.mic?100000:68000);
    begin();
    const turn=await result.promise;
    let reopened=false;
    if(turn.receipt&&opt.reopen&&!error&&!why){
      reopened=await driver.matches(host.pages,'reopen');
      note('reopen.readback',{ok:reopened,pages:host.pages.length});
      if(!reopened)error='重开核验失败';
    }
    if(why==='voice_stop'&&host.pages.length){
      // Read only. Recheck after the previous batch would have continued.
      const verify=base.createDriver(dir,note,new AbortController().signal);
      Object.assign(verify,{windowId:driver.windowId,docId:driver.docId});
      await delay(3300);
      await verify.check();
      const unchanged=await verify.matches(host.pages);
      note('stop.readback',{unchanged,pages:host.pages.length,exported:fs.existsSync(driver.output)});
      if(!unchanged)error='停止后内容变化';
    }
    const incompleteReplay=!!opt.wav&&(clipIndex!==opt.interrupt.length||turns.id!==clipIndex);
    if(planned&&!why&&!error&&(incompleteReplay||host.pages.length!==count))
      error='计划页数或改口轮数不完整';
    const ok=!!turn.receipt&&!error&&!why;
    const summary={ok,state:ok?'verified':error?'failed':'cancelled',model,m4:false,reason:error||why,
      pages:host.pages.length,reopened,exported:fs.existsSync(driver.output),generations:turns.id+1};
    note('result',summary);
    fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx'});
    if(!ok)process.exitCode=1;
    bar.send({mode:ok?'done':error?'error':'paused',label:ok?'原稿与导出已核验':error?'执行未完成':'已停止',done:true});
    await delay(1400);
  }finally{
    clearInterval(interval);clearTimeout(deadline);
    if(!finished)stop('exit');
    host.link.close();io?.end();recognizer?.close();bar?.end();
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
