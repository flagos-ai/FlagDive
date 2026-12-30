// One process per visible, explicitly started voice session. No HTTP listener,
// untrusted webpage, persistent transcript, microphone recording, or shell tools.
'use strict';
const {Duplex}=require('./duplex.cjs');
const {Desktop}=require('./desktop.cjs');
const {Listener}=require('./intent.cjs');
const rehearsal=require('./rehearsal.cjs');
const readline=require('node:readline');
const {execFileSync}=require('node:child_process');
const demo=process.argv[2]==='--demo';
if(process.argv[2]&&!demo)throw Error('invalid mode');
const recording=demo?rehearsal.load(process.argv[3]):null;
let clipStart,finishReplay,decision,spokenStop=false;
function notify(event,data={}) {
  if(demo&&event==='clip')clipStart=performance.now();
  if(demo&&clipStart)data={...data,ms:Math.round(performance.now()-clipStart)};
  if(process.stdout.writable && !process.stdout.destroyed)
    process.stdout.write(JSON.stringify({...data,event})+'\n');
}
let active, closed=false, ending=false, micReady=false, lastAudio=Date.now();
const desk=new Desktop((event,data)=>{
 if(event==='dispatch')notify('executing');
 if(event==='action' && data.status==='running')notify('action',{label:data.label});
});
// Local recognition is advisory. The UI separately gates window focus.
// Only the original duplex tool call can create an approvable desktop task.
const listener=new Listener((event,fields)=>{
 if(ending||closed)return;
 if(event==='voice_stop'){
   spokenStop=true;decision=null;cancelTask('voice_stop');notify(event);return;
 }
 if(event==='withdraw'||event==='intent_unavailable')decision=null;
 if(active)return;
 notify(event,fields);
 if(event==='candidate'){
   const d=decision={app:fields.app,stable:false};
   desk.check().then(status=>{
     if(decision!==d||ending||active)return;
     d.status=status;announce(d);
   }).catch(()=>{});
 }
 if(event==='intent'&&decision?.app===fields.app){decision.stable=true;announce(decision)}
});
function announce(d){
 if(d.stable&&d.status&&decision===d&&!active&&!ending&&!spokenStop){
   notify('window_ready',{app:d.app,ok:d.status.ok===true});
 }
}
function feed(frame){
 lastAudio=Date.now();
 if(!voice.input(frame))return false;
 listener.input(frame);return true;
}
const voice=new Duplex({
 emit(event,fields){
   if(event==='ready'){
     micReady=true;lastAudio=Date.now();
     if(demo)finishReplay=rehearsal.replay(recording,feed,notify,stop);
   }
   if(event==='speech.confirmed'&&!ending){
     if(active&&!active.started)decline(active.id,'revised');
     decision=null;spokenStop=false;listener.begin();
   }
   if(event==='speech.end'){decision=null;listener.finish()}
   if(demo&&['tool.applied','tool.invalid','tool.cancelled'].includes(event))notify(event,{});
   if(event==='text'){
     fields.text=fields.text.split(/<\/?(?:function|param|tools?)|→\s*已调用工具/)[0];
     if(!fields.text)return;
   }
   if(['ready','speech.confirmed','speech.end','interrupt','text','audio.done','failure'].includes(event))notify(event,fields);
 },
 audio(b){if(!ending&&!demo)notify('speaker',{data:b.toString('base64')})},
 onCall(id,message){
   decision=null;listener.end();
   if(demo){
     notify('demo_request',{message});
     voice.respond(id,{ok:false,executed:false,reason:'rehearsal_only'});return;
   }
   if(spokenStop){voice.respond(id,{ok:false,executed:false,reason:'voice_stop'});return}
   if(ending||active){voice.respond(id,{ok:false,reason:'busy'});return}
   // Show the exact text that the user is approving. No global preference
   // changes. Benchmark replay bypasses this live-only clarification.
   if(/文本编辑|TextEdit/i.test(message) && /保存|save|(?:cmd|command)\s*\+?\s*s/i.test(message)){
     message+='\n\n操作提示：切换应用后等待画面更新，不点击预览工具栏。文本编辑输入后单独执行 wait 3000，再按 cmd+s。目标不明确时停止。';
   }
   if(message.length>500){voice.respond(id,{ok:false,executed:false,reason:'too_long'});notify('declined',{reason:'too_long'});return}
   active={id,message};
   active.timeout=setTimeout(()=>decline(id,'expired'),45000);
   notify('request',{id,message});
 },
 onCancel(id){if(active?.id===id)cancelTask('cancelled')},
 onClose(summary){
   finishReplay?.();listener.close();
   clearInterval(guard);clearTimeout(limit);closed=true;micReady=false;
   cancelTask('disconnected');notify('ended',demo?summary:{});input.close();process.stdin.pause();
   setTimeout(()=>process.exit(0),1500).unref();
 }
});
function decline(id,reason){
 if(active?.id!==id||active.started)return;
 clearTimeout(active.timeout);active=null;
 voice.respond(id,{ok:false,executed:false,reason});notify('declined',{reason});
}
function cancelTask(reason){
 if(!active)return;
 const a=active;clearTimeout(a.timeout);active=null;
 if(a.started)desk.cancel();
 voice.respond(a.id,{ok:false,reason});notify('cancelled');
}
async function approve(id){
 if(demo||ending||!active||active.id!==id||active.started)return;
 const req=active;req.started=true;clearTimeout(req.timeout);
 const r=await desk.run(req.message).catch(()=>({ok:false,message:'桌面通道不可用'}));
 if(active!==req)return;
 active=null;
 const result={ok:r.ok===true,message:String(r.message||'未收到完成信息').slice(0,240)};
 voice.respond(req.id,result);notify('result',result);
}
function stop(){
 if(ending||closed)return;
 ending=true;decision=null;finishReplay?.();listener.close();cancelTask('user_stop');
 if(voice.state==='ready')voice.end();else voice.close();
 setTimeout(()=>{if(!closed)voice.close()},2000).unref();
}
const input=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
input.on('line',line=>{
 try{
   if(ending||closed)return;
   const m=JSON.parse(line);
   if(demo){if(m.type==='stop')stop();return}
   if(m.type==='mic'&&micReady){
     const frame=Buffer.from(m.data,'base64');
     if(frame.length!==640)throw Error('mic frame');
     feed(frame);
   }else if(m.type==='approve')approve(m.id);
   else if(m.type==='decline')decline(m.id,'user_declined');
   else if(m.type==='cancel')cancelTask('user_stop');
   else if(m.type==='stop')stop();
 }catch{stop()}
});
input.on('close',stop);
process.stdout.on('error',stop);
process.once('SIGTERM',stop);
process.once('SIGINT',stop);
const guard=setInterval(()=>{
 if(micReady && Date.now()-lastAudio>9000){notify('failure',{message:'长时间没有收到麦克风输入'});stop()}
},1000);
const limit=setTimeout(()=>{notify('failure',{message:'本次对话已满 15 分钟，可重新开始'});stop()},900000);
try{
 const route=execFileSync('/sbin/route',['-n','get',require('./gateway.cjs').gateway()],{encoding:'utf8',timeout:2000});
 if(!/interface: en\d+/.test(route))throw Error('not LAN');
 voice.connect();
}catch{notify('failure',{message:'请先接入语音服务器所在的局域网'});stop()}
