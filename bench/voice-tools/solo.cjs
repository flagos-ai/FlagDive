// One real-time, unaltered voice fixture. No planner endpoint or answers.
// In flow mode local speech can also stage a return and validate a row.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const {setting}=require('../../FlagDive/gateway.cjs');
const {Surface,stream}=require('../../FlagDive/solo/surface.cjs');
const {Actions,normalizeApp}=require('../../FlagDive/solo/tools.cjs');
const {createDesktopRuntime}=require('../../FlagDive/plugins/desktop/index.cjs');
const {Duplex}=require('../../FlagDive/duplex.cjs');
const {Realtime}=require('../../FlagDive/solo/realtime.cjs');
const {streamNative}=require('../../FlagDive/solo/native-stream.cjs');
const {RTCTransport,streamRTC}=require('../../FlagDive/rtc/transport.cjs');
const {DocumentTask}=require('../../FlagDive/solo/task.cjs');
const {OverlapActions,Continuation,clearOnly}=require('../../FlagDive/solo/overlap.cjs');
const {QuickActions,EarlyFocus}=require('../../FlagDive/solo/early.cjs');
const {GuardedActions,Reminder,statusPCM}=require('../../FlagDive/solo/guarded.cjs');
const {TableActions}=require('../../FlagDive/solo/table.cjs');
const bench=path.resolve(__dirname,'..'),fixtures=path.join(bench,'fixtures');
const [task,directory,binary,picture,option]=process.argv.slice(2);
if(!['A2','B2','C3'].includes(task)||!picture||!binary||!directory||![undefined,'--run'].includes(option))throw Error('solo.cjs A2|B2|C3 new-dir surface-binary order-image [--run]');
process.umask(0o077);
const native=setting('REALTIME')==='1';
const rtc=setting('RTC')==='1';
const quick=setting('EARLY')==='1';
const guarded=setting('STATUS')==='1';
const table=setting('TABLE')==='1';
const overlap=setting('FLOW')==='1';
const quiet=overlap&&setting('QUIET')!=='0';
const continuation=overlap?new Continuation():null;
let ended=0;
if(table&&!guarded&&!(overlap&&quick))throw Error('table mode requires guarded profile');
if(guarded&&!quick)throw Error('status requires early focus');
if(quick&&!native)throw Error('early focus requires realtime');
const hz=Number(setting('SEND_HZ')??1),captureHz=Number(setting('CAPTURE_HZ')??hz);
if(overlap&&(!rtc||hz!==10||guarded))throw Error('invalid overlap settings');
if(rtc?(!native||![1,5,10].includes(hz)||captureHz!==10):
   (![1,5].includes(hz)||![1,5].includes(captureHz)||captureHz<hz||(!native&&captureHz!==1)))throw Error('bad rates');
const Session=native?Realtime:Duplex,play=rtc?streamRTC:native?streamNative:stream;
const dir=fs.realpathSync(directory);
const roots=['runs',native?'2026-12-30-fps':'2026-12-30-omni'].map(x=>path.resolve(bench,'../experiments',x)+path.sep);
if(!roots.some(root=>dir.startsWith(root))||!process.env.CPM_KIT||!path.isAbsolute(process.env.CPM_KIT))throw Error('missing trial context');
const file=name=>path.join(dir,name),doc=file('Bench.txt'),image=fs.realpathSync(picture);
function matches(f,buf){
 const s=fs.lstatSync(f);return s.isFile()&&s.nlink===1&&s.size===buf.length&&fs.readFileSync(f).equals(buf);
}
const original=fs.readFileSync(path.join(fixtures,'Orders.png'));
if(!image.startsWith(bench+'/')||!matches(image,original)||!matches(doc,Buffer.from('TEST-START')))throw Error('fixture guard');
if(!/interface: en\d+/.test(execFileSync('/sbin/route',['-n','get',require('../../FlagDive/gateway.cjs').gateway()],{encoding:'utf8'})))throw Error('LAN only');
const wav=fs.readFileSync(path.join(fixtures,'spoken-'+task+'.wav')),i=wav.indexOf('data',36);
if(i<0||wav.readUInt16LE(20)!==1||wav.readUInt16LE(22)!==1||wav.readUInt32LE(24)!==16000||wav.readUInt16LE(34)!==16)throw Error('wav format');
const pcm=wav.subarray(i+8,i+8+wav.readUInt32LE(i+4));
function proxy(){
 const script="import sys,json;sys.path.insert(0,sys.argv[1]);import deploy as d;s=d.bridge();assert not s['active'];\nif d.listener(46330): d.identify();assert not d.api('interaction/live').get('active')\nprint(json.dumps([s['octopus']['requests'],s['octopus']['errors']]))";
 return JSON.parse(execFileSync('/usr/bin/python3',['-IB','-c',script,process.env.CPM_KIT],{encoding:'utf8',timeout:5000,stdio:['ignore','pipe','ignore']}));
}
const before=proxy();
const main=task==='C3'?'Calculator':'Preview',surface=new Surface(binary,doc,image);
// High-frequency screenshots must not hold up focus or keystroke checks.
const camera=native&&!rtc?new Surface(binary,doc,image):surface;
let closed=false,stopped=false,log,t0=performance.now(),observer,observation,actions,voice,controller,working;
let runtime,model;
let lastReply=0,activated=false,doneTool=false,error,early;
const clock=()=>Math.round(performance.now()-t0);
const progress=rtc&&(table||overlap)?new DocumentTask(d=>record('task_state',d)):null;
function record(event,data={}){
 const msg={...data,event,ms:clock()};
 if(log!==undefined)fs.writeSync(log,JSON.stringify(msg)+'\n');
 if(!['frame','audio','vision','frame.flushed','unit.done','image.accepted','capture'].includes(event))console.log(JSON.stringify(msg));
 return msg;
}
function note(event,data={}){
 if(overlap&&event==='rtc.backpressure'&&actions){
   actions.latest=null;
   if(continuation.next)continuation.next.expired=true;
 }
 if(overlap&&event==='frame'&&data.app==='Mask')actions.latest=null;
 if(overlap&&event==='wire')continuation.response(data);
 if(overlap&&event==='tool_call')continuation.proposalResponse=data.response_id;
 if(overlap&&event==='text'&&!data.suppressed)continuation.narrator=data.response_id;
 if(overlap&&event==='tool_result')continuation.result(data.result,performance.now(),data.unchanged);
 if(overlap&&event==='tool.applied')continuation.applied(data.unit_id);
 const msg=record(event,data);
 progress?.observe(msg);
 if(overlap&&event==='tool_result'&&actions.saved&&data.id===progress.writeId&&
    data.result.ok&&data.result.status==='saved')voice.sealDocument(progress);
}
function stop(why){
 if(stopped||closed)return;
 stopped=true;error=why;controller?.abort();note('stop',{reason:why});
 if(voice)voice.close();else void finish({errors:1});
}
async function finish(stats){
 if(closed)return;
 closed=true;early?.close();controller?.abort();surface.close();camera.close();
 clearTimeout(watchdog);
 if(working)await working.catch(()=>{});
 await actions?.close();
 if(observer){
   try{fs.writeFileSync(file('stop'),'',{flag:'wx'})}
   catch(e){if(e.code!=='EEXIST')throw e}
   const id=setTimeout(()=>{if(observer.pid&&observer.exitCode===null)observer.kill()},4000);
   await observation;clearTimeout(id);
 }
 let end;
 try{end=proxy()}catch{error||='no proxy count'}
 const summary={...stats,stop_reason:error,task_state:progress?.phase,task_reason:progress?.reason,
   model_saved:actions?.saved??false,source_intact:matches(image,original),
   m4_requests:end?end[0]-before[0]:null,proxy_errors:end?end[1]-before[1]:null};
 note('finish',summary);
 if(log!==undefined)fs.closeSync(log);
 if(stats.errors||error||summary.m4_requests!==0||!summary.source_intact||(progress&&progress.phase!=='complete'))process.exitCode=1;
}
function start(at,unix){
 t0=at;activated=true;
 fs.writeFileSync(file('submit.json'),JSON.stringify({unix_ms:unix+1000})+'\n',{flag:'wx'});
 fs.writeFileSync(file('start'),'',{flag:'wx'});
 note('clip',{task,duration_ms:pcm.length/32,start_ms:1000,unix_ms:unix+1000});
}
function advance(){
 const type=continuation.due(voice,{ended,busy:!!working,source:actions.seenSource,
   fresh:actions.fresh()&&actions.latest.captured>=(continuation.after??0),
   terminal:progress.terminal||actions.written||actions.stalled||stopped});
 if(type){voice.post({type});note('flow.continue',{type,units:voice.units,after:continuation.waitUntil})}
}
function release(owner){
 working=null;
 const next=continuation?.release(owner,actions.latest,performance.now());
 if(closed||stopped||owner.signal.aborted)return;
 if(!next){
   if(owner.calculating&&owner.confirmed)actions.tryReturn();
   return;
 }
 if(!next.valid)return voice.respond(next.id,{ok:false,status:next.reason});
 note('flow.resumed',{id:next.id,delay_ms:Math.round(performance.now()-next.now)});
 onCall(next.id,next.name,next.args,next.response);
}
function focusEarly(app,from='TextEdit'){
 const owner=controller=new AbortController();
 owner.target=app;
 actions.signal=owner.signal;
 working=(async()=>{
   await actions.current(from);
   if(overlap){
     const reply=await runtime.dispatch({id:'local-'+app,name:'switch_app',args:{app},signal:owner.signal,model});
     if(!reply.ok)return;
     continuation.confirm(owner,reply);
   }else await actions.focus(app,true);
   note(app==='TextEdit'?'editor_staged':'source_ready',{app});
 })().catch(e=>{
   if(!owner.signal.aborted&&!closed)stop(e.message.slice(0,70));
 }).finally(()=>release(owner));
}
function onCall(id,name,args,response){
 if(overlap&&actions.saved){
   voice.respond(id,{ok:false,status:'already_saved'});return;
 }
 if(overlap&&actions.stalled){
   voice.respond(id,{ok:false,status:'closed'});return;
 }
 if(overlap&&(!ended||clock()<1000+pcm.length/32)&&(name==='save_text'||name==='save_table')){
   voice.respond(id,{ok:false,status:'listening'});return;
 }
 if(working&&continuation?.defer(id,name,args,controller,ended,performance.now(),response)){
   note('flow.queued',{id,name});return;
 }
 if(working||!activated||stopped||clock()>=89000||actions.saved||(progress&&!progress.begin(id,name,clock()))){
   voice.respond(id,{ok:false,reason:actions.saved?'already_saved':'busy'});return;
 }
 const owner=controller=new AbortController();owner.id=id;
 if(overlap){
   owner.response=response;
   if(name==='switch_app'&&typeof args.app==='string')owner.target=normalizeApp(args.app);
   if(name==='calculator_keys'){owner.calculating=true;owner.clearing=clearOnly(args.keys);owner.target='Calculator'}
   if(actions.latest)continuation.observe(owner,actions.latest);
 }
 working=runtime.dispatch({id,name,args,signal:owner.signal,model}).then(result=>{
   continuation?.confirm(owner,result);
   if(overlap&&actions.stalled)continuation.finalDenial=id;
   lastReply=clock();
   if(!owner.signal.aborted&&!closed)voice.respond(id,result);
 }).catch(e=>{
   if(owner.signal.aborted||closed)return;
   const why=e.message.split(':')[0].slice(0,70);
   note('action_error',{why});
   voice.respond(id,{ok:false,reason:why});
   stop(why);
 }).finally(()=>release(owner));
}
const watchdog=setTimeout(()=>stop('deadline'),104000);
process.once('SIGINT',()=>stop('cancelled'));process.once('SIGTERM',()=>stop('cancelled'));
(async()=>{
 const state=await surface.request('state');
 if(state.app!=='TextEdit'||state.text!=='TEST-START')throw Error('focus fresh TextEdit copy');
 await surface.request(main);
 if(option!=='--run'){console.log('Ready. No actions or images sent.');clearTimeout(watchdog);surface.close();camera.close();return}
 if(['start','stop','submit.json','observe.jsonl','voice.jsonl'].some(x=>fs.existsSync(file(x))))throw Error('old trial');
 log=fs.openSync(file('voice.jsonl'),'wx');
 const guided=setting('PREVIEW_HINT')==='1',remember=setting('REMEMBER')==='1';
 if(quick&&(guided||remember))throw Error('conflicting profiles');
 note('policy',{harness:'pi',native,rtc,verify_caret:rtc,captureHz,hz,guided,remember,planner:false,local_asr:quick,quick,guarded,table,overlap});
 const reminder=guarded?new Reminder(statusPCM(),note):null;
 const Driver=overlap?OverlapActions:table?TableActions:guarded?GuardedActions:quick?QuickActions:Actions;
 actions=new Driver({surface,doc,binary:path.resolve(binary),allowed:['TextEdit',main],guided,remember,note,alive:()=>!closed&&!stopped&&clock()<90000&&observer?.exitCode===null&&!fs.existsSync(file('stop'))});
 if(overlap&&table){
   actions.table=true;
   actions.prepareReturn=()=>{
     if(working||closed||stopped||!progress.canAct||actions.stalled||
        !actions.fresh()||actions.latest.app!==main)return false;
     note(ended?'staged_return':'early_return',{from:actions.latest.app});
     focusEarly('TextEdit',actions.latest.app);return true;
   };
 }
 if(quick)early=new EarlyFocus({note,allowed:actions.allowed,focus:focusEarly,cancel:stop,
   onHypothesis:table?(text,end)=>actions.hypothesis(text,end):guarded?(text,end)=>actions.rowCheck.observe(text,end):undefined,
   enabled:()=>activated&&!working&&!actions.count&&!closed&&!stopped&&clock()<1000+pcm.length/32});
 actions.verifyCaret=rtc;
 actions.canWrite=()=>activated&&(!overlap||ended>0)&&(!quick||early.ended)&&!progress?.terminal&&clock()>=1000+pcm.length/32;
 runtime=await createDesktopRuntime({actions,table,guarded,quick,remember,note,overlap});
 if(closed||stopped)return;
 await actions.open();
 observer=spawn('/usr/bin/python3',['-B',path.join(bench,'watch.py'),dir,'--preroll','1'],{stdio:'ignore'});
 observation=new Promise(resolve=>{observer.once('close',resolve);observer.once('error',resolve)});
 for(let i=0;i<600;i++){
   if(fs.existsSync(file('observe.jsonl'))&&fs.readFileSync(file('observe.jsonl'),'utf8').includes('"ready"'))break;
   if(i===599||observer.exitCode!==null)throw Error('observer unavailable');
   await delay(60);
 }
 const tools=runtime.declarations;
 const transport=rtc?()=>new RTCTransport({binary,doc,image,table,note,overlap,omni:overlap,
    shown:f=>{continuation?.observe(controller,f);actions.shown(f)},observed:o=>actions.observed(o)}):undefined;
 voice=new Session({mode:'omni',transport,hz,tools,...(overlap?{omni:true,scope:'overlap',quiet}:{}),audio:()=>{},onClose:finish,onCall,onCancel(id){
   if((controller?.id===id||continuation?.next?.id===id)&&working)stop('call cancelled')
 },emit(type,d){
   note(type,d);
   if(type==='ready')model=d.model??d.checkpoint_version;
   if(table&&!overlap&&type==='text')actions.reply=(actions.reply+d.text).slice(-512);
   if(type==='failure')error=d.message;
   if(overlap&&type==='tool.applied'&&d.id===continuation.finalDenial)
     progress.move('failed',clock(),actions.stalled);
   if(type==='tool.applied'&&actions.saved&&(!progress||progress.phase==='complete'))doneTool=true;
   if(type==='ready')play({voice,surface:camera,pcm,start,note,captureHz,shown:f=>actions.shown(f),
       onSpeech:(buf,last)=>{
         early?.input(buf,last);
         if(overlap&&!last&&actions.latest?.app===main)advance();
         if(overlap&&last){
           ended=voice.samples;
           if(!early)note('voice_fed',{sent_ms:pcm.length/32});
         }
       },
       terminalPending:()=>overlap&&voice.receipts&&(actions.saved||actions.stalled||progress.terminal),
       onSilence:overlap?()=>advance():guarded?(buf,elapsed)=>reminder.fill(buf,elapsed,
         early.ended&&actions.seenSource&&!working&&!actions.written&&!actions.saved&&!stopped&&!progress?.terminal):undefined,
       finish:n=>{
         if(fs.existsSync(file('stop'))){stop('cancelled');return true}
         progress?.tick(clock(),Boolean(working));
         if(overlap&&actions.saved){
           // The old 2.8 s settle timer cannot confirm a late denial. Wait
           // for its real consumption even after the verified write.
           if(continuation.drained(voice,doneTool&&!working,clock()-lastReply))return true;
           if(progress.phase!=='failed')return false;
         }
         if(progress?.phase==='failed'&&!working){
           if(!overlap)return true;
           // Refuse and acknowledge late requests while the last unit is
           // still open. A failed attempt can drain, but never become a pass.
           continuation.failedAt??=clock();
           return voice.units===n&&continuation.drained(voice,true,clock()-continuation.failedAt);
         }
         if(n>=90)return true;
         if(working)return false;
         return actions.saved&&doneTool&&clock()-lastReply>=2800;
       }}).catch(e=>stop(e.message));
 }});
 voice.connect();
})().catch(e=>stop(e.message.slice(0,100)));
