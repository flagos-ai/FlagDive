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

function declarations(hybrid){
  const control='按语音直接动手。所有目标窗口已授权，仅可编辑已打开的空白文稿，不能新建。每次只调用一个工具，观察最新画面后继续，不要口述步骤和内容。';
  const tool=(name,description,fields={})=>({name,description:description+control,
    parameters:{type:'object',additionalProperties:false,properties:fields,required:Object.keys(fields)}});
  const point={x:{type:'integer',description:'归一化横坐标 0 到 1000'},y:{type:'integer',description:'归一化纵坐标 0 到 1000'}};
  return [
    tool('click','单击画面，左上角为原点。',point),
    tool('double_click','双击坐标处的对象。',point),
    tool('scroll','在指定位置滚动，正数向上，负数向下。',{...point,lines:{type:'integer'}}),
    tool('switch_app','按 Command+Tab 切到上一应用。steps 取 1 或 2，对应按一次或两次 Tab。',{steps:{type:'integer'}}),
    tool('next_window','按 Command+反引号切换当前应用的窗口。'),
    tool('key','按键盘快捷键，cmd+a 全选，backspace 删除，cmd+z 撤销。',{key:{type:'string'}}),
    tool('type','在当前文稿的插入点输入指定文本。',{text:{type:'string'}}),
    tool('finish','确认任务已经完成。'),
    ...(hybrid?[tool('observe','读取当前获准窗口的无障碍元素。')]:[])
  ];
}
function lowLevel(name,data){
  if(name==='next_window')return {action:'key',key:'cmd+backtick'};
  if(name==='switch_app'){
    if(![1,2].includes(data.steps))throw Error('Unavailable shortcut');
    return {action:'key',key:data.steps===2?'cmd+tab+tab':'cmd+tab'};
  }
  return {...data,action:name};
}
function post(manifest,command,signal){
  return new Promise((accept,reject)=>{
    const child=execFile(binary,['--pixel-input',manifest],{timeout:1300,signal},(err,out)=>{
      if(err)reject(Error('Input not confirmed: '+out.trim().slice(0,32)));
      else accept();
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(JSON.stringify(command));
  });
}

async function runPixels({manifest,wav,observe,signal,note}){
  const {createRuntime}=await import('../../pi/runtime.mjs');
  const tools=declarations(!!observe);
  const runtime=createRuntime({plugins:[{id:'computer',tools:()=>tools}],note});
  const pcm=wavPCM(wav);
  const lifetime=new AbortController(),active=AbortSignal.any([lifetime.signal,signal]);
  const group=observe?'B':'C';
  let frame,units=0,busy=false,done=false,stop,errors=0,count=0;
  let last=Math.ceil(1+pcm.length/32000);
  const current=()=>frame?.stamp&&performance.now()-frame.captured<500;
  function media(type,data){
    if(type==='frame'&&data.app==='Mask')frame=undefined;
    note(type,data);
  }
  return new Promise(resolveRun=>{
    const abort=()=>voice.close('stopped');
    const voice=new Realtime({scope:'pixels',hz:10,
      tools:tools.map(t=>({...t,parameters:{type:'object',properties:t.parameters.properties,required:t.parameters.required}})),
      transport:()=>new RTCTransport({binary,doc:manifest,image:'--pixels',note:media,shown:f=>{frame=f}}),
      emit(type,data){
        if(type==='unit.done')units++;
        if(type!=='image.accepted')note(type,data);
        if(type==='ready')streamRTC({voice,pcm,start(){note('input',{group,model,m4:false,transcript:false,
          video:'SCStream',duration_ms:pcm.length/32})},finish(n){
          stop=done?'finished':count>=12?'limit':errors>=3?'rejections':units-last>12?'stalled':n>=55?'deadline':null;
          return !!stop&&!busy;
        }}).catch(e=>voice.close(e.message));
      },
      async onCall(id,name,args){
        const reply=r=>voice.respond(id,r);
        if(active.aborted||voice.state!=='ready'||done||busy||count>=12)
          return reply({ok:false,reason:'操作已暂停'});
        count++;busy=true;
        const prior=frame;
        try{
          const result=await runtime.dispatch({id,name,args,model,signal:active,execute:async data=>{
            if(!current()||!prior||prior.stamp!==frame.stamp)throw Error('Stale observation');
            if(name==='finish'){done=true;return {ok:true}}
            if(name==='observe')return {ok:true,elements:await observe(frame.app)};
            if(name==='key'&&!['cmd+a','backspace','cmd+z'].includes(data.key))
              throw Error('Unavailable shortcut');
            if(voice.samples<16000+pcm.length/2)throw Error('Speaking');
            const command=lowLevel(name,data);
            note('input.submit',{id,name,frame_id:frame.id,serial:frame.serial,scope:frame.app});
            await post(manifest,{...command,stamp:prior.stamp},active);
            active.throwIfAborted();
            const after=performance.now();
            note('input.sent',{id,name});
            // Require a post-action slot acknowledged by the RTC receiver.
            const switching=name==='next_window'||name==='switch_app';
            const observed=()=>current()&&frame.captured>=after+210&&(!switching||frame.stamp!==prior.stamp);
            while(performance.now()-after<2200&&!observed())
              await wait(20,null,{signal:active});
            if(!observed())throw Error('No post-action video');
            note('input.observed',{id,name,frame_id:frame.id,scope:frame.app,serial:frame.serial,
              window_changed:prior.stamp!==frame.stamp});
            const receipt={};
            if(observe){
              const snapshot=frame;
              try{
                const elements=await observe(snapshot.app);
                if(current()&&snapshot.stamp===frame.stamp)receipt.elements=elements;
              }catch{note('ax.unavailable',{id})}
            }
            return {...receipt,ok:true,status:'操作已发出。查看新画面，立即调用下一项工具，完成后调用 finish。'};
          }});
          last=units;errors=0;reply(result);
        }catch(e){
          errors++;note('input.rejected',{id,name,reason:e.message});
          if(active.aborted)return;
          if(e.message.startsWith('Input not confirmed')||e.message==='No post-action video')
            return voice.close('Unverified input');
          reply({ok:false,reason:'尚未执行，查看最新画面再决定。'});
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
module.exports={runPixels,declarations,lowLevel};
