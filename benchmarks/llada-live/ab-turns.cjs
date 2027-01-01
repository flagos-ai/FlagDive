'use strict';
const {randomUUID}=require('node:crypto');
const {setTimeout:wait}=require('node:timers/promises');
const {Realtime,model}=require('../../FlagDive/solo/realtime.cjs');
const {Scheduler}=require('../../FlagDive/solo/scheduler.cjs');
const {SpeechGate}=require('../../FlagDive/solo/turns.cjs');
const {desktop,loopback}=require('./desk-run.cjs');
const {editor,tools:edits}=require('./row-device.cjs');
const {Authority,observe,inlineTools}=require('./ab-state.cjs');
const {tape}=require('./turn-tape.cjs');
const inlineArm=arm=>['I','J','K','L'].includes(arm);
const declarations=arm=>inlineArm(arm)?inlineTools([...edits,observe]):[...edits,observe];

async function run({arm,source,desk,runtime,note}){
  const task_id=randomUUID(),state=new Authority(),done=Promise.withResolvers();
  let turn=0,controller,scheduler,rt,media,job,origin,stop,closed=false;
  let sample=0,quietAfter=Infinity,lastFrame,changed=0,maxAge=0;
  let queued=0,playing=false,tail=0,notice;
  const device=editor({desk,runtime,model,emit:note,verified:()=>{}});
  const revision=()=>state.revision;
  const fence=['J','K','L'].includes(arm)?new (require('./unit-fence.cjs').UnitFence)(note):null;
  function settle(decision){
    if(!decision)return;
    const {id,name,args}=decision.call;
    if(decision.ok)call(id,name,args);
    else{
      note('refused',{id,name,revision:revision(),reason:'unbound'});
      answer(id,name,'stale');
    }
  }
  const ready=()=>turn>0&&!gate.listening&&!gate.hot&&!stop;
  function cutoff(reason){
    if(stop)return;
    flushNotice();
    settle(fence?.retire());
    stop=reason;
    controller?.abort(Error(reason));
    rt.inputSeal={retired:new Set()};
    note('cutoff',{reason});
  }
  const gate=new SpeechGate({pause(_,onset){
    turn++;
    if(turn>1){
      flushNotice();
      settle(fence?.retire());
      controller.abort(Error('speech'));
      state.onset();
      note('fence',{task_id,reason:'speech',revision:revision()});
      note('cleared',{active:playing,queued,turn});
      queued=0;
      if(playing)note('sink',{active:false,turn});
      playing=false;
    }
    quietAfter=Infinity;
    controller=new AbortController();
    scheduler=new Scheduler({task:task_id,generation:revision(),signal:controller.signal,
      ready,note,checkFront:()=>desk.frame()});
    note('onset',{onset,turn,revision:revision(),floor:rt.units});
  }});
  gate.armed=true;
  function answer(id,name,status,posted=false){
    if(stop)return;
    const ok=rt.respond(id,{action:name,posted,status:state.receipt(arm==='L'?arm:inlineArm(arm)?'I':arm,status)});
    if(!ok)throw Error('Missing result channel');
  }
  // Retain only an ID for the denied action. The original arguments are
  // never kept or retried. Deliver its result when the user finishes.
  function flushNotice(){
    if(!notice)return;
    const {id,name}=notice;
    notice=null;
    note('release',{id,revision:revision(),at:quietAfter});
    if(ready()&&Number.isFinite(quietAfter))fence?.issued(id,revision(),quietAfter);
    answer(id,name,'stale');
  }
  let inFlight,ending;
  async function deferFinish(id,args,write,signal){
    const {canFinish}=require('./finish-barrier.cjs');
    const rev=revision();
    note('await.finish',{id,write:write.id,revision:rev});
    const ok=await canFinish({write,revision:rev,signal,
      active:()=>!stop&&revision()===rev&&ready()&&inFlight===write,
      applied:key=>rt.calls.get(key)==='applied',frame:device.frame});
    ending=null;
    if(stop)return;
    note('finish.fence',{id,write:write.id,revision:rev,ok});
    if(ok)return call(id,'finish',args);
    note('refused',{id,name:'finish',revision:rev,reason:'unverified'});
    answer(id,'finish','unverified');
  }
  function call(id,name,args){
    const rev=revision();
    if(stop)return;
    // Never retain a proposal across a speech boundary or queue two edits.
    // A quiet microphone can precede the server's media watermark.
    // Both reasons reject the proposal, so keep the same completion veto.
    const early=turn>1&&rt.units*1000<quietAfter;
    if(arm==='L'&&name==='type'&&turn>1&&(!ready()||early))state.interruptedAppend(args,rev);
    if(arm==='L'&&name==='finish'&&state.unfinished){
      note('refused',{id,name,revision:rev,reason:'outstanding'});
      answer(id,name,'incomplete');
      return;
    }
    if(['K','L'].includes(arm)&&!ending&&job&&name==='finish'&&!Object.keys(args).length&&
       inFlight&&inFlight.revision===rev&&ready()&&!fence.busy){
      ending=deferFinish(id,args,inFlight,controller.signal).catch(error=>rt.close(error.message));
      return;
    }
    const atomic=inlineArm(arm)&&name==='type'&&Object.hasOwn(args,'revise_at');
    const eligible=atomic?state.inline(rev,args):state.permits(rev,name,args);
    if(fence&&atomic&&eligible&&ready()&&!job&&!ending&&fence.wait({id,name,args},{
      revision:rev,unit:rt.units,at:quietAfter,now:performance.now()}))return;
    if(job||ending||fence?.busy||!ready()||early||!eligible){
      const reason=job?'busy':!ready()?'listening':rt.units*1000<quietAfter?'early':'unauthorized';
      note('refused',{id,name,revision:rev,reason});
      if(arm!=='A'&&reason==='listening'&&turn>1&&!notice){
        notice={id,name};
        note('defer.result',{id,revision:rev});
      }else answer(id,name,'stale');
      return;
    }
    const signal=controller.signal;
    const check=()=>{
      signal.throwIfAborted();
      if(stop||rev!==revision()||!ready())throw Error('Lost permission');
      desk.frame();
    };
    const bound=name==='type'?{id,revision:rev}:null;
    inFlight=bound;
    job=scheduler.run(id,name,async()=>{
      check();
      if(name==='observe'){
        const result=await runtime.dispatch({id,name,args,model,signal,execute:async input=>{
          check();
          await device.frame();
          check();
          return {...input};
        }});
        check();
        const ok=state.authorize(result,rev);
        note('intent',{id,...result,accepted:ok,revision:rev,unit:rt.units});
        answer(id,name,ok?result.intent:'held',ok);
        if(ok&&result.intent==='pause')source.paused();
        if(ok&&result.intent==='cancel')cutoff('cancel');
        return result;
      }
      const dispatch=device.bind({task_id,signal,revision:rev});
      const beforeWrite=atomic?input=>{
        check();
        if(!state.inline(rev,input)||!state.authorize({intent:'revise',line:input.line},rev))
          throw Error('Unbound inline edit');
        note('intent',{id,intent:'revise',line:input.line,revision:rev,accepted:true,inline:true,unit:rt.units});
      }:undefined;
      const result=await dispatch({id,name,args},check,beforeWrite);
      check();
      if(name==='type'){
        if(result.status!=='saved')throw Error('Write unverified');
        state.verified(rev,result.line,result.lines);
        bound.saved=true;
      }
      note('receipt',{id,revision:rev,result});
      answer(id,name,result.status,true);
      if(name==='finish')cutoff('finish');
      else source.verified(result.lines);
      return result;
    }).catch(error=>{
      if(bound)bound.failed=true;
      if(stop)return;
      note('failure',{id,message:error.message});
      answer(id,name,'unverified');
      cutoff('unverified');
    }).finally(()=>{if(bound)bound.settled=true;job=null});
  }
  async function pump(){
    note('start',{task_id,arm,unit:1000,hz:10});
    for(let i=0;i<50*47;i++){
      await wait(Math.max(0,origin+20*(i+1)-performance.now()));
      if(closed)return;
      if(i%5===0){
        const frame=desk.frame();
        if(lastFrame&&frame.png!==lastFrame.png)changed++;
        maxAge=Math.max(maxAge,Date.now()-frame.wall);
        lastFrame=frame;
        rt.picture(frame.png);
      }
      const {chunk,info}=stop?{chunk:Buffer.alloc(640)}:source.read(playing);
      if(info)note('clip',{...info,offset:i*20,playing});
      if(!stop){
        const talking=gate.listening;
        gate.input(chunk,i*20);
        if(talking&&!gate.listening){
          quietAfter=(i+1)*20;
          flushNotice();
          note('quiet',{turn,revision:revision(),at:quietAfter});
        }
        if(!gate.listening&&!gate.hot&&gate.quiet>=18)gate.armed=true;
        const active=queued>0;
        queued=Math.max(0,queued-480);
        if(active!==playing){
          playing=active;
          if(active)source.packet(performance.now());
          note('sink',{active,turn});
        }
      }
      rt.input(chunk);
      sample++;
      if(i===50*45-1)cutoff('deadline');
      if(stop&&sample%50===0){
        if(++tail===2){rt.end();return}
      }
    }
  }
  function emit(kind,event){
    if(['ready','tool_call','tool_result','tool.received','tool.applied','first.audio','failure',
      'drained','tool.retired','session.done','argument.rejected'].includes(kind))
      note(kind,{...event,unit:rt.units,revision:revision()});
    if(kind==='tool.applied')fence?.applied(event.id,event.unit_id);
    if(kind==='unit.done'&&fence?.busy)settle(fence.finish(event,{
      revision:revision(),ready:ready()&&!job,at:quietAfter,now:performance.now()}));
    if(kind==='ready'){
      if(!rt.receipts){rt.close('Missing receipts');return}
      origin=performance.now();
      media=pump().catch(e=>rt.close(e.message));
    }
  }
  rt=new Realtime({tools:declarations(arm),scope:'pixels',transport:loopback,omni:true,hz:10,unitMs:1000,emit,
    onCall:call,onCancel:()=>cutoff('cancel'),onAudio:b64=>{
      if(stop||state.silent||turn>1&&(state.phase==='held'||state.phase==='pause'))return;
      queued+=Math.floor(Buffer.from(b64,'base64').length/2);
    },onClose:stats=>{closed=true;cutoff('closed');done.resolve(stats)}});
  rt.connect();
  const stats=await done.promise;
  await Promise.allSettled([job,media,ending]);
  note('done',{...stats,arm,changed,maxAge,packets:rt.packets,sent:sample});
  if(stats.errors)process.exitCode=1;
}

async function main(){
  const arm=process.argv[2]?.match(/^turn-([ABIJKL])$/)?.[1];
  if(!arm||process.env.AB_ISOLATED!=='yes'||process.env.AB_INSTRUCTIONS)throw Error('Private session required');
  const source=tape(process.argv[3]);
  const {createRuntime}=await import('../../FlagDive/pi/runtime.mjs');
  const start=performance.now();
  const note=(event,fields)=>console.log(JSON.stringify({event,ms:Math.round((performance.now()-start)*100)/100,...fields}));
  const runtime=createRuntime({plugins:[{id:'editor',label:'Editor',tools:()=>declarations(arm)}],note});
  const desk=desktop([]);
  try{await desk.ready;await run({arm,source,desk,runtime,note})}
  finally{await desk.close()}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={run};
