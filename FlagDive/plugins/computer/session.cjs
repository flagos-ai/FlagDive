'use strict';
const {resolve}=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {Realtime,model}=require('../../solo/realtime.cjs');
const {RTCTransport,streamRTC}=require('../../rtc/transport.cjs');
const {wavPCM}=require('../../solo/presentation.cjs');

// AX-only evaluation. The gateway requires a timed video track, so use
// the hardware test plane. Never capture other windows between applications.
function runComputer({pc,brief,wav,targets,signal,note,transport,planner}){
  const pcm=wavPCM(wav);
  const tools=structuredClone(pc.declarations);
  const generation=pc.generation;
  const context='可用窗口：'+JSON.stringify(targets)+'。语音任务原文：'+brief+
    '。每次只做一个动作。得到结果后立即执行下一步，直至写入目标。只用最新的控件编号。全程安静，不朗读结果。';
  // The native endpoint accepts only the basic subset of JSON Schema.
  // Keep the strict enum and additionalProperties checks in Pi.
  for(const tool of tools){
    tool.description+=' '+context;
    const field=tool.parameters.properties.target;
    if(field)tool.parameters.properties.target={type:'string',description:'窗口代号，选择 '+field.enum.join(' 或 ')};
    delete tool.parameters.additionalProperties;
  }
  const ids=new Map();
  let serial=0,units=0,busy=false,written=false,completed=false,calls=0,finishedAt;
  const spokenUnits=Math.ceil(1+pcm.length/32000);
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
        return {id,role:e.role,text:e.text,editable:e.editable};
      });
    // Report actual state and available affordances. Never provide the
    // desired value or replay a text operation after an ambiguous receipt.
    const editable=elements.some(e=>e.editable);
    const status=written?'已核验写入，停止操作':editable?
      '尚未写入。信息齐全时立即调用 type 填入目标，不要口述。':
      '任务未完成。请直接执行下一步，切换窗口用 focus。';
    return {ok:true,target,front,elements,status};
  }
  return new Promise((resolveTask,reject)=>{
    const abort=()=>{pc.takeover();voice.close('stopped')};
    const voice=new Realtime({scope:'computer',hz:10,tools,
      transport:transport||(()=>new RTCTransport({binary:resolve('.build/SurfaceRTC'),doc:'-',image:'-',
        test:true,note(){},shown(){}})),
      emit(type,data){
        if(type==='unit.done')units++;
        if(['tool_call','tool_result','failure','ready','text'].includes(type))note(type,data);
        if(type==='tool.applied'&&written===data.id){completed=true;finishedAt=units}
        if(type==='ready')streamRTC({voice,pcm,start(){note('input',{model,m4:!!planner,group,
          source:'AX',video:'neutral',duration_ms:pcm.length/32})},
          finish:n=>{
            const reason=completed&&units>finishedAt?'verified':calls>=12?'call_limit':
              units-progress>14?'no_progress':n>=65?'deadline':null;
            if(!reason||(busy&&n<65))return false;
            note('computer.finish',{reason,units});
            return true;
          }}).catch(e=>voice.close(e.message));
      },
      async onCall(id,name,args){
        const reply=r=>voice.respond(id,r);
        if(signal.aborted||busy||(written&&name!=='readback')||calls>=12)
          return reply({ok:false,reason:'等待指令结束或当前操作完成'});
        busy=true;calls++;
        try{
          // A call can precede unit.done on the same ordered channel.
          // Hold exactly one call, and never dispatch on an expired turn.
          while(units<spokenUnits&&voice.state==='ready')await delay(20,undefined,{signal});
          if(voice.state!=='ready')return;
          signal.throwIfAborted();
          const data={...args};
          if(name==='type'||name==='click'){
            const ref=ids.get(data.id);
            if(!ref||ref.target!==data.target)throw Error('Unobserved element');
            data.id=ref.id;
          }
          const result=await pc.dispatch({id,name,args:data,model,generation});
          signal.throwIfAborted();
          if(name==='request_plan')return reply(await consult(result.reason));
          history.push({name,target:data.target,ok:true});
          if(name==='type')written=id;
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
          if(!signal.aborted&&!written&&planner&&!planner.requests&&hidden&&prior?.hidden&&prior.target===args.target){
            try{return reply(await consult('repeated_failure'))}catch{}
          }
          if(!signal.aborted)reply({ok:false,reason:'无法操作。请聚焦目标窗口，使用最新返回的控件编号。'});
        }finally{busy=false}
      },
      onClose(stats){
        signal.removeEventListener('abort',abort);
        note('computer.done',{stats,completed,calls,group,plannerRequests:planner?.requests??0});
        if(!completed||stats.errors){
          if(!signal.aborted)pc.takeover();
          reject(Error('No verified write receipt'));
        }else resolveTask({calls,stats});
      }});
    signal.throwIfAborted();
    signal.addEventListener('abort',abort,{once:true});
    voice.connect();
  });
}
module.exports={runComputer};
