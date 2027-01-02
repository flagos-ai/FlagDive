'use strict';
const {setTimeout:delay}=require('node:timers/promises');
const {Realtime,model}=require('./realtime.cjs');
const {Receipts}=require('./receipts.cjs');
const {ProgressWatch,ReplyTail}=require('./turns.cjs');
const {SpokenReplies}=require('./spoken-replies.cjs');

// A new generation gets a new function-call channel. Keep audio on a bounded
// FIFO while connecting. Never replay audio already delivered to the model.
function session({host,plugin,pi,gen,signal,driver,source,play,note,done}){
  let slot,frame,accepted=-1,units=0,busy,receipt,failed,errors=0,queued;
  const tail=new ReplyTail();
  const write=(type,data)=>note(type,{...data,generation:gen});
  const replies=new SpokenReplies(write);
  const runtime=pi.createRuntime({plugins:[plugin],note:write});
  const watch=new ProgressWatch();
  const guard=()=>{
    signal.throwIfAborted();
    if(voice.state!=='ready'||failed)throw Error('当前会话已失效');
  };
  // SurfaceRTC has a 2.7 s limit for a masked Keynote surface. Wait
  // inside that budget, then re-check the pinned document before dispatch.
  const queue=new Receipts({driver,note:write,guard,reacquireMs:1650});
  queue.generation=gen;
  driver.mark=()=>frame;
  const abort=()=>{
    replies.clear();
    queue.invalidate('superseded');
    if(host.stopping())host.link.close();
    else host.link.retire(gen);
    voice.close();
  };
  async function visible(before,index){
    const start=performance.now();
    let candidate;
    while(performance.now()-start<5200){
      guard();
      if(!slot)candidate=undefined;
      if(!candidate&&frame?.app===plugin.app&&frame.captured>start&&frame.id===slot?.capture_id&&
          (frame.epoch!==before.epoch||frame.serial>before.serial)){
        candidate={index:slot.index,serial:frame.serial,capture_id:frame.id};
      }
      if(candidate&&accepted>=candidate.index&&units*10>candidate.index){
        write('edit.frame',{page:index,...candidate,units});return;
      }
      await delay(20);
    }
    throw Error('缺少操作后的窗口画面');
  }
  async function preview(){
    if(busy||host.pages.length||host.preview.active||voice.state!=='ready')return;
    const work=queue.dispatch('preview',0,async(mark,transition,active)=>{
      write('preview.request');
      await driver.preview(true);
      host.preview.active=true;
      active();
      transition('readback');
      write('preview.readback');
      await visible(mark,0);
      write('preview.visible');
      if(driver.snapshots)await driver.snapshot(driver.snapshotId++);
    }).catch(error=>{
      if(!signal.aborted)write('preview.failure',{reason:error.message});
    }).finally(()=>{if(busy===work)busy=null});
    busy=work;
    await work;
  }
  async function pump(){
    const origin=voice.ws.start=performance.now();
    for(let i=0;voice.state==='ready';i++){
      const left=origin+i*20-performance.now();
      if(left>0)await delay(left);
      if(voice.state!=='ready')return;
      if(i%50===0&&(tail.expired(performance.now())||i>=4400))break;
      if(i%5===0)voice.sample();
      const chunk=source(i);
      if(!voice.input(chunk))return;
      if(!signal.aborted&&replies.pump(delta=>play(delta,gen))&&receipt)tail.bump(performance.now());
    }
    voice.end();
  }
  function onCall(id,name,args){
    const deny=reason=>voice.respond(id,{ok:false,reason});
    if(busy||queued||receipt||host.exported)return deny('上一个操作正在执行或已经完成');
    const reference=host.referenced?.();
    if(!reference&&!host.permitted(units))return deny('尚未听到明确的新指令，请等待用户说完');
    if(!frame||frame.app!==plugin.app||performance.now()-frame.captured>450)return deny('工作窗口暂时不可用');
    if(!reference)host.arm();
    queued=id;
    const before=queue.serial;
    const work=runtime.dispatch({id,name,args,model,signal,execute:async(validated,progress)=>{
      guard();
      const edit=plugin.parseEdit(name,validated);
      plugin.validateHint?.(edit);
      if(reference){
        const until=performance.now()+16000;
        if(!host.ended()||!host.permitted(units))write('intent.wait',{id});
        while(!host.ended()||!host.permitted(units)){
          guard();
          if(performance.now()>=until)throw Error('本轮录音未确认');
          await delay(25);
        }
        guard();
        host.arm();
      }
      write('intent',{id,kinds:edit.edits.map(e=>e.kind),exportFile:edit.exportFile});
      const ctx={edit,driver,queue,note:write,progress,pages:host.pages,
        limits:host.limits(),visible,check:guard,preview:host.preview};
      if(!host.batch)return plugin.perform(ctx);
      return host.batch({signal,guard,note:(type,meta)=>write(type,{...meta,batch_generation:meta.generation,generation:gen}),
        run:check=>plugin.perform({...ctx,check,admit:()=>host.floor.wait(check)}),
        verify:async result=>result.ok&&await driver.matches(host.pages)});
    }}).then(result=>{
      guard();
      if(result.exported)host.exported=id;
      voice.respond(id,result);
    }).catch(error=>{
      if(signal.aborted){write('retired',{id});return}
      write('edit.failure',{id,reason:error.message});
      // Keep Pi errors, native diagnostics and argument schemas local.
      deny(plugin.retryMessage?.(error)||'未能完成本次操作。请核对用户要求，直接修正，不要口述过程。');
      if(queue.serial!==before||++errors>=3)voice.close(error.message);
    }).finally(()=>{busy=null;queued=null});
    busy=work;
  }
  function telemetry(type,data){
    if(type==='frame'){
      if(data.app===plugin.app)slot=data;
      else frame=slot=undefined;
    }
    write(type,data);
  }
  function emit(type,data={}){
    write(type,data);
    if(type==='image.accepted')accepted=data.index;
    if(type==='tool_result'){
      watch.reset();
      if(!data.result?.ok)replies.retry();
    }
    if(type==='first.audio'&&host.permitted(units))host.arm();
    if(type==='unit.done'){
      units=data.index+1;
      const state=watch.tick(units,!busy&&!receipt&&!host.exported&&host.permitted(units),
        host.waitLimit??Infinity);
      if(state==='waiting'){
        host.arm();
        write('tool.wait',{errors,units});
      }
      if(state==='timeout')voice.close(errors?'模型未纠正无效操作':'未收到可执行的模型操作');
    }
    if(type==='failure')failed=data.message;
    if(type==='tool.applied'&&data.id===host.exported){
      receipt=data.id;
      tail.start(performance.now(),host.playbackEnabled);
    }
    if(receipt&&type==='text'&&data.text?.trim())tail.bump(performance.now());
    if(type==='ready'){
      host.ready();
      pump().catch(e=>voice.close(e.message));
    }
  }
  const voice=new Realtime({scope:plugin.scope,tools:runtime.declarations,hz:10,emit,onCall,
    onSpeech:event=>{
      if(signal.aborted||!host.playbackEnabled)return;
      if(host.exported)replies.confirm();
      replies.receive(event);
      if(receipt&&event.type==='response.output_audio.delta')tail.bump(performance.now());
    },
    transport:()=>host.link.open({gen,note:telemetry,
      shown:f=>{frame=f}}),
    onClose:async stats=>{
      signal.removeEventListener('abort',abort);
      await busy;
      done({gen,stats,failed,receipt,interrupted:signal.aborted});
    }});
  signal.throwIfAborted();
  signal.addEventListener('abort',abort,{once:true});
  voice.connect();
  return {preview,close:reason=>voice.close(reason)};
}
module.exports={session};
