'use strict';
// Model-facing data is restricted to media and action receipts. Window
// identity travels locally between the SCK filter and the event guard.
const {execFile}=require('node:child_process');
const {resolve}=require('node:path');
const {setTimeout:wait}=require('node:timers/promises');
const {Realtime,model}=require('../../solo/realtime.cjs');
const {RTCTransport,streamRTC}=require('../../rtc/transport.cjs');
const {wavPCM}=require('../../solo/presentation.cjs');
const binary=resolve(__dirname,'../../../.build/SurfaceRTC');

function declarations(){
  const control='每次一步，收到结果后看新画面继续调用，直到完成。静默操作。';
  const tool=(name,description,fields={})=>({name,description:description+control,
    parameters:{type:'object',additionalProperties:false,properties:fields,required:Object.keys(fields)}});
  const point={x:{type:'integer',description:'归一化横坐标 0 到 1000'},y:{type:'integer',description:'归一化纵坐标 0 到 1000'}};
  return [
    tool('click','单击选择，双击打开。左上角为原点。',point),
    tool('double_click','双击打开坐标处的对象。',point),
    tool('scroll','在指定位置滚动，正数向上，负数向下。',{...point,lines:{type:'integer'}}),
    tool('switch_app','切换到其他应用查看或操作，使用 Command+Tab。steps 取 1 或 2，对应按一次或两次 Tab。',{steps:{type:'integer'}}),
    tool('next_window','切换到已打开的另一份文稿或窗口，同一应用内使用 Command+反引号。'),
    tool('key','仅在可写目标文稿使用快捷键，cmd+a 全选，backspace 删除，cmd+z 撤销。',{key:{type:'string'}}),
    tool('type','只在已打开的空白目标文稿输入文本。',{text:{type:'string'}}),
    tool('finish','确认任务已经完成。')
  ];
}
// Do not clamp coordinates or substitute a target. Return a bound only,
// so the next action still has to come from the model.
function refusal(name,data){
  if(['click','double_click','scroll'].includes(name)&&
    ![data.x,data.y].every(v=>Number.isInteger(v)&&v>=0&&v<=1000))
    return '坐标越界，未点击。请重新看图定位。横坐标 x、纵坐标 y 都是 0 到 1000 的整数，原点在左上角。';
  if(name==='scroll'&&(!Number.isInteger(data.lines)||!data.lines||Math.abs(data.lines)>5))
    return '未滚动。lines 只接受 -5 至 -1 或 1 至 5 的整数。';
  if(name==='type'&&(typeof data.text!=='string'||!data.text.length||data.text.length>64||/\p{Cc}/u.test(data.text)))
    return '未输入。只允许 1 到 64 个 UTF-16 单元，不含控制字符。';
  if(name==='switch_app'&&![1,2].includes(data.steps))
    return '未切换。steps 只接受整数 1 或 2。';
  if(name==='key'&&!['cmd+a','backspace','cmd+z','cmd+tab','cmd+tab+tab','cmd+backtick'].includes(data.key))
    return '没有按键。仅支持全选 cmd+a、删除 backspace、撤销 cmd+z 和切换应用或文稿。';
}
function lowLevel(name,data){
  const reason=refusal(name,data);
  if(reason)throw Error(reason);
  if(name==='next_window')return {action:'key',key:'cmd+backtick'};
  if(name==='switch_app'){
    return {action:'key',key:data.steps===2?'cmd+tab+tab':'cmd+tab'};
  }
  return {...data,action:name};
}
// Classify only an explicit pre-event denial as retryable. A timeout may
// have left a partial click, key chord or write in another process.
function deniedBeforeInput(err,out){
  return err?.code===77&&!err.signal&&!err.killed&&out.trim()==='not-posted';
}
function feedback(name,changed,elements,reason){
  const status=reason?{posted:false,reason}:{posted:true,window_changed:changed};
  const result={action:name,...status,task:'in_progress',
    request:reason?'请换一种操作。':'根据新画面继续调用工具，完成才用 finish。'};
  // Fit the upstream FC limit without serializing half of an AX entry.
  if(Array.isArray(elements)){
    result.elements=[];
    for(const item of elements){
      result.elements.push(item);
      if(JSON.stringify(result).length>3000){result.elements.pop();break}
    }
  }
  return result;
}
function post(manifest,command,signal){
  return new Promise((accept,reject)=>{
    const child=execFile(binary,['--pixel-input',manifest],{timeout:1300,signal},(err,out)=>{
      if(deniedBeforeInput(err,out))reject(Error('Input denied before posting'));
      else if(err)reject(Error('Input not confirmed: '+out.trim().slice(0,32)));
      else accept();
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(command));
  });
}

// Keep only authorization stamps, never media or text. A masked slot
// restarts the settling interval. Repeated RTP frames cannot advance it.
class WindowGuard {
  denied=new Set();
  update(frame){
    if(this.stamp!==frame?.stamp)this.since=frame?.captured;
    this.stamp=frame?.stamp;
  }
  observed(frame,after,prior,switching,opening){
    if(!frame?.stamp||this.stamp!==frame.stamp||frame.captured-after<210)return false;
    if(prior!==frame.stamp)return frame.captured-this.since>=200;
    return !switching&&(!opening||frame.captured-after>=1100);
  }
  check(name,stamp){
    if(name==='type'&&this.denied.has(stamp))throw Error('Previously denied window');
  }
}
async function runPixels({manifest,wav,observe,signal,note}){
  const {createRuntime}=await import('../../pi/runtime.mjs');
  // Holding the advertised tool set fixed makes the scoped receipt the
  // only source of AX information in the hybrid arm.
  const tools=declarations();
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>tools}],note});
  const pcm=wavPCM(wav);
  const lifetime=new AbortController(),active=AbortSignal.any([lifetime.signal,signal]);
  const group=observe?'B':'C';
  let shownFrame,previousClick;
  let frame,units=0,busy=false,done=false,stop,errors=0,count=0;
  let last=Math.ceil(1+pcm.length/32000);
  const current=()=>frame?.stamp&&performance.now()-frame.captured<500;
  const guard=new WindowGuard();
  // RTP continues across FC barriers. Use the last delivered frame for
  // model scope, and a fresh local capture for the independent safety check.
  function shown(f){shownFrame=f}
  function media(type,data){
    if(type==='capture'){
      frame=data.stamp&&data.app!=='Mask'?{...data,captured:data.mono_ms}:undefined;
      guard.update(frame);
    }
    if(type==='frame'&&data.app==='Mask')shown(undefined);
    note(type,data);
  }
  return new Promise(resolveRun=>{
    const abort=()=>voice.close('stopped');
    const voice=new Realtime({scope:'pixels',hz:10,
      tools:tools.map(t=>({...t,parameters:{type:'object',properties:t.parameters.properties,required:t.parameters.required}})),
      transport:()=>new RTCTransport({binary,doc:manifest,image:'--pixels',note:media,shown}),
      emit(type,data){
        if(type==='unit.done')units++;
        if(type==='tool.applied')last=Math.max(last,units);
        if(type!=='image.accepted')note(type,data);
        if(type==='ready')streamRTC({voice,pcm,lockstep:true,
          onSpeech(_,end){if(end)note('speech.end',{})},
          start(){note('input',{group,model,lockstep:true,m4:false,transcript:false,
          video:'SCStream',duration_ms:pcm.length/32})},finish(n){
          stop=done?'finished':count>=12?'limit':errors>=3?'rejections':units-last>12?'stalled':n>=55?'deadline':null;
          // Leave one input unit for the server to consume even a final
          // finish/refusal receipt. Never dispatch again while draining.
          if(stop&&[...voice.calls.values()].some(v=>v!=='applied')&&n<56)return false;
          return !!stop&&!busy;
        }}).catch(e=>voice.close(e.message));
      },
      async onCall(id,name,args){
        const reply=r=>voice.respond(id,r);
        if(active.aborted||voice.state!=='ready'||done||busy||count>=12||errors>=3||stop)
          return reply({ok:false,reason:'操作已暂停'});
        count++;busy=true;
        const prior=frame;
        let submitted=false;
        try{
          const result=await runtime.dispatch({id,name,args,model,signal:active,execute:async data=>{
            if(!current()||!prior||prior.stamp!==frame.stamp||!shownFrame||
                shownFrame.stamp!==frame.stamp||shownFrame.epoch!==frame.epoch||
                performance.now()-shownFrame.captured>1000)throw Error('Stale observation');
            if(voice.samples<16000+pcm.length/2)throw Error('Speaking');
            if(name==='finish'){done=true;return {ok:true}}
            const command=lowLevel(name,data);
            guard.check(name,prior.stamp);
            // Repeating an identical selection cannot open the object.
            // Reject a replay, never promote a click to a double-click.
            const click=name==='click'?[frame.stamp,data.x,data.y].join(':'):null;
            if(click&&previousClick===click)throw Error('Repeated selection');
            note('input.submit',{id,name,frame_id:frame.id,serial:frame.serial,scope:frame.app,
              shown_id:shownFrame.id,shown_age_ms:Math.round(performance.now()-shownFrame.captured)});
            submitted=true;
            await post(manifest,{...command,stamp:prior.stamp},active);
            active.throwIfAborted();
            const after=performance.now();
            note('input.sent',{id,name});
            // Waiting for another model slot here would deadlock FC.
            // Observe SCStream now, then resample live RTP in the next unit.
            const switching=command.action==='key'&&['cmd+tab','cmd+tab+tab','cmd+backtick'].includes(command.key);
            const observed=()=>current()&&guard.observed(frame,after,prior.stamp,switching,name==='double_click');
            while(performance.now()-after<3000&&!observed())
              await wait(20,null,{signal:active});
            if(!observed())throw Error('No post-action video');
            note('input.observed',{id,name,frame_id:frame.id,scope:frame.app,serial:frame.serial,
              window_changed:prior.stamp!==frame.stamp});
            const stamp=frame.stamp;
            previousClick=stamp===prior.stamp?click:null;
            let elements;
            if(observe){
              const snapshot=frame;
              try{
                const visible=await observe(snapshot.app);
                if(current()&&snapshot.stamp===frame.stamp)elements=visible;
              }catch{note('ax.unavailable',{id})}
            }
            if(!current()||frame.stamp!==stamp)throw Error('No post-action video');
            note('receipt.ready',{id,observed_ms:Math.round(performance.now()-after)});
            return feedback(name,prior.stamp!==frame.stamp,elements);
          }});
          last=Math.max(last,units);errors=0;reply(result);
        }catch(e){
          if(e.message!=='Speaking')errors++;
          note('input.rejected',{id,name,reason:e.message});
          if(active.aborted)return;
          if(submitted){
            if(e.message!=='Input denied before posting')return voice.close('Unverified input');
            if(name==='type')guard.denied.add(prior.stamp);
          }
          last=Math.max(last,units);
          if(e.message==='Speaking')return reply({posted:false,reason:'语音还未结束，听完再操作。'});
          const reason=e.message==='Repeated selection'?'刚才已发送相同单击，未重复。请重新看图。':
            refusal(name,args)||(name==='type'
            ? '未写入。请核对当前画面和编辑权限，不要对同一窗口重复输入。'
            : '本次操作未执行。请查看最新画面，更换操作。');
          reply(feedback(name,undefined,undefined,reason));
        }finally{busy=false}
      },
      onClose(stats){
        signal.removeEventListener('abort',abort);lifetime.abort();
        const result={group,stats,stop,done,count,plannerRequests:0};
        note('computer.done',result);
        resolveRun(result);
      }
    });
    signal.throwIfAborted();
    signal.addEventListener('abort',abort,{once:true});
    voice.connect();
  });
}
module.exports={runPixels,declarations,lowLevel,feedback,deniedBeforeInput,WindowGuard};
