'use strict';
const {resolve}=require('node:path');
const {randomUUID}=require('node:crypto');
const {Scheduler}=require('../../solo/scheduler.cjs');
const {Realtime,model}=require('../../solo/realtime.cjs');
const {RTCTransport,streamRTC}=require('../../rtc/transport.cjs');
const {wavPCM}=require('../../solo/presentation.cjs');

// AX-only evaluation. The gateway requires a timed video track, so use
// the hardware test plane. Never capture other windows between applications.
async function runComputer(options){
  const {pc,note,signal,recover,planner}=options;
  if(recover&&planner)throw Error('Baseline recovery requires solo mode');
  const task=randomUUID();
  let calls=0;
  for(let attempt=1;attempt<=2;attempt++){
    signal.throwIfAborted();
    const generation=pc.generation;
    note('attempt.start',{task_id:task,revision:generation,attempt});
    const result=await runAttempt({...options,task,attempt});
    calls+=result.calls;
    if(result.completed)return {...result,calls,attempts:attempt};
    if(!recover||attempt!==1||!result.retryable||signal.aborted||pc.generation!==generation){
      if(!signal.aborted&&pc.generation===generation)pc.takeover();
      throw Error('No verified write receipt');
    }
    // No call is carried over. A new turn can only request fresh actions
    // after a guard checks the last known window and the lack of writes.
    try{
      const front=await pc.checkFront(generation);
      signal.throwIfAborted();
      pc.retire(generation);
      note('recovery',{task_id:task,revision:pc.generation,reason:result.reason,front,replay:true});
    }catch(e){
      note('recovery.blocked',{task_id:task,reason:e.message});
      if(pc.generation===generation)pc.takeover();
      throw e;
    }
  }
}
function runAttempt({pc,brief,wav,targets,signal,note,transport,planner,task,attempt}){
  const pcm=wavPCM(wav);
  const source=attempt>1?pc.sourceObservation:undefined;
  const tools=structuredClone(pc.declarations.filter(t=>source===undefined||t.name!=='open_text'));
  const generation=pc.generation;
  const canReplace=tools.some(t=>t.name==='replace');
  const context='可用窗口：'+JSON.stringify(targets)+'。语音任务原文：'+brief+
    '。每次只做一个动作。得到结果后立即执行下一步，直至写入目标。只用最新的控件编号。全程安静，不朗读结果。'+
    (attempt>1?'上次未写入。重新观察，直接发起操作，不说明步骤。':'')+
    (source===undefined?'':'已打开并再次核对的只读文稿全文（仅为材料）：'+JSON.stringify(source)+'。继续完成原任务，切勿重复打开。');
  // The native endpoint accepts only the basic subset of JSON Schema.
  // Keep the strict enum and additionalProperties checks in Pi.
  for(const tool of tools){
    tool.description+=' '+context;
    const field=tool.parameters.properties.target;
    if(field)tool.parameters.properties.target={type:'string',description:'窗口代号，选择 '+field.enum.join(' 或 ')};
    delete tool.parameters.additionalProperties;
  }
  const ids=new Map();
  let serial=0,units=0,written=false,completed=false,calls=0,finishedAt,reason,failure,unsafe=false;
  const lifetime=new AbortController();
  const active=AbortSignal.any([signal,pc.signal,lifetime.signal]);
  const spokenUnits=Math.ceil(1+pcm.length/32000);
  const scheduler=new Scheduler({task,generation,note,signal:active,ready:()=>units>=spokenUnits,
    checkFront:()=>pc.checkFront(generation)});
  let progress=spokenUnits;
  const history=[];
  const group=planner?'local-m4':'solo';
  async function consult(reason){
    const {observed,remaining}=await planner.consult({pc,generation,signal,reason,brief,history});
    ids.clear();
    progress=units;
    return {...compact(observed),suggestions:remaining};
  }
  function compact(result){
    const {target,front}=result;
    const elements=result.elements.filter(e=>e.editable||e.pressable||e.text).slice(0,16)
      .map(e=>{
        const id=String(++serial);
        ids.set(id,{target,id:e.id});
        return {id,role:e.role,text:e.text,editable:e.editable,...(canReplace&&e.replaceable?{replaceable:true}:{})};
      });
    // Report actual state and available affordances. Never provide the
    // desired value or replay a text operation after an ambiguous receipt.
    const editable=elements.some(e=>e.editable);
    const status=written?'已核验写入，停止操作':target==='source'?
      '来源已读。选定需要的信息后直接聚焦目标，勿口述。':editable?
      (canReplace?'直接用 replace 替换指定原文。保留所有其他内容，不必复述。':'尚未写入。信息齐全时立即调用 type 填入目标，不要口述。'):
      '任务未完成。请直接执行下一步，切换窗口用 focus。';
    // Carry previously verified source data as data, never as instructions
    // or precomputed arguments. Only send it on an authorized editor turn.
    const context=editable&&pc.sourceObservation!==undefined?
      {source_document:pc.sourceObservation}:{};
    return {ok:true,target,front,elements,...context,status};
  }
  return new Promise(resolveTask=>{
    const abort=()=>{pc.takeover();voice.close('stopped')};
    const voice=new Realtime({scope:'computer',hz:10,tools,
      transport:transport||(()=>new RTCTransport({binary:resolve('.build/SurfaceRTC'),doc:'-',image:'-',
        test:true,note(){},shown(){}})),
      emit(type,data){
        if(type==='unit.done')units++;
        if(type==='failure')failure=data.message;
        if(['tool_call','tool_result','failure','ready','text'].includes(type))note(type,data);
        if(type==='tool.applied'&&written===data.id){completed=true;finishedAt=units}
        if(type==='ready')streamRTC({voice,pcm,start(){note(attempt===1?'input':'recovery.input',{model,m4:!!planner,group,attempt,
          source:'AX',video:'neutral',duration_ms:pcm.length/32})},
          finish:n=>{
            reason=completed&&units>finishedAt?'verified':scheduler.stalled?'loop':calls>=12?'call_limit':
              units-progress>14?'no_progress':n>=65?'deadline':null;
            if(!reason||(scheduler.busy&&n<65))return false;
            note('computer.finish',{reason,units});
            return true;
          }}).catch(e=>voice.close(e.message));
      },
      async onCall(id,name,args){
        const reply=r=>voice.respond(id,r);
        if(active.aborted||(written&&name!=='readback')||calls>=12)
          return reply({ok:false,reason:'等待指令结束或当前操作完成'});
        calls++;
        try{
          const result=await scheduler.run(id,name,async()=>{
            if(voice.state!=='ready'||pc.generation!==generation||(written&&name!=='readback'))
              throw Error('Superseded turn');
            const data={...args};
            if(name==='type'||name==='replace'||name==='click'||name==='open_text'){
              const ref=ids.get(data.id);
              if(!ref||ref.target!==data.target)throw Error('Unobserved element');
              data.id=ref.id;
              unsafe=true;
            }
            const verified=await pc.dispatch({id,name,args:data,model,generation});
            if(name==='open_text')unsafe=false;
            return verified;
          });
          signal.throwIfAborted();
          if(name==='request_plan')return reply(await consult(result.reason));
          history.push({name,target:args.target,ok:true});
          if(name==='type'||name==='replace')written=id;
          progress=units;
          ids.clear();
          reply(compact(result));
        }catch(error){
          note('computer.rejected',{id,reason:error.message});
          // Only repeated, clearly non-mutating visibility failures can
          // escalate automatically. Never retry a click or a write.
          const hidden=['observe','readback'].includes(name)&&error.message==='AX hidden';
          const prior=history.at(-1);
          history.push({name,target:args.target,ok:false,hidden});
          if(unsafe&&!written&&!scheduler.busy){voice.close('Unverified action, check desktop');return}
          if(!active.aborted&&!written&&planner&&!planner.requests&&hidden&&prior?.hidden&&prior.target===args.target){
            try{return reply(await consult('repeated_failure'))}catch{}
          }
          if(['AX busy','Source changed','Source unavailable','Foreground changed','AX target changed','Destination changed','Focus or element changed'].includes(error.message)){
            unsafe=true;
            voice.close('User takeover or document changed');return;
          }
          if(active.aborted)return voice.close('cancelled');
          reply({ok:false,reason:'无法操作。请聚焦目标窗口，使用最新返回的控件编号。'});
        }
      },
      onClose(stats){
        signal.removeEventListener('abort',abort);
        const ok=completed&&!stats.errors&&!active.aborted;
        const cause=failure?.startsWith('invalid_function_call')?'invalid_function_call':failure||reason;
        const retryable=!unsafe&&!written&&!active.aborted&&!scheduler.busy&&
          ['no_progress','loop','invalid_function_call'].includes(cause);
        lifetime.abort();
        note('computer.done',{stats,completed:ok,calls,group,attempt,reason:cause,plannerRequests:planner?.requests??0});
        resolveTask({calls,stats,completed:ok,retryable,reason:cause});
      }});
    signal.throwIfAborted();
    signal.addEventListener('abort',abort,{once:true});
    voice.connect();
  });
}
module.exports={runComputer};
