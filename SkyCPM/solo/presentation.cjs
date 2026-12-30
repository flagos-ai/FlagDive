'use strict';
// One voice request, one new document, one model-owned batch of edits.
// Each native operation is read back before the next. Never substitute a
// transcript, a local writer or an inferred export when the tool is absent.
const {createHash}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {Realtime,model}=require('./realtime.cjs');
const {RTCTransport,streamRTC}=require('../rtc/transport.cjs');
const {tools,command}=require('./slides.cjs');
const {Receipts}=require('./receipts.cjs');

function wavPCM(buf){
  if(buf.toString('ascii',0,4)!=='RIFF'||buf.toString('ascii',8,12)!=='WAVE')throw Error('Expected WAV');
  let fmt,data;
  for(let i=12;i+8<=buf.length;){
    const n=buf.readUInt32LE(i+4),key=buf.toString('ascii',i,i+4);
    i+=8;
    if(i+n>buf.length)throw Error('Truncated WAV');
    if(key==='fmt ')fmt=buf.subarray(i,i+n);
    if(key==='data')data=buf.subarray(i,i+n);
    i+=n+(n%2);
  }
  if(!fmt||fmt.length<16||fmt.readUInt16LE(0)!==1||fmt.readUInt16LE(2)!==1||
      fmt.readUInt32LE(4)!==16000||fmt.readUInt16LE(14)!==16||
      !data||data.length%2||data.length<32000||data.length>32000*45)
    throw Error('Expected 1–45s of mono PCM16 WAV at 16 kHz');
  return data;
}
const sha=b=>createHash('sha256').update(b).digest('hex');

async function applyPages({pages,driver,guard,visible,note,queue=new Receipts({driver,guard,note})}){
  for(const [index,page] of pages.entries()){
    await queue.dispatch('insert',index,async (mark,transition,check)=>{
      note('edit.request',{index,layout:page.layout});
      let result;
      try{
        result=await driver.insert(index,page);
        if(!result.ok||result.count!==index+1)throw Error('Keynote did not confirm the edit');
      }catch(error){
        // A lost reply is not a failed write. Read once, never type twice.
        check();
        if(!driver.matches||!(await driver.matches(pages.slice(0,index+1))))throw error;
        check();
        result={ok:true,count:index+1,reconciled:true};
        queue.reconciled++;
      }
      queue.confirmed=index+1;
      transition('readback');
      note('edit.readback',{index,...result});
      check();
      await visible(mark,index);
      transition('observed');
      check();
      if(driver.snapshots)await driver.snapshot(index);
    });
  }
  await queue.dispatch('save',pages.length,async()=>{
    note('save.request',{pages:pages.length});
    await driver.save(pages);
    note('save.readback',{pages:pages.length});
  });
  return queue.dispatch('export',pages.length,async (_mark,transition,check)=>{
    note('export.request',{format:'PowerPoint'});
    await driver.export(pages.length);
    transition('exported');
    check();
    const result=await driver.verify(pages);
    if(!result.ok||result.pages!==pages.length)throw Error('PPTX verification failed');
    note('export.verified',result);
    return result;
  });
}
function present({wav,brief,driver,note,signal,meter}){
  const pcm=wavPCM(wav),duration=pcm.length/32;
  note('input',{model,mode:brief?'audio+verbatim_text':'audio',brief,wav_sha256:sha(wav),duration_ms:duration,
    m4:false,tools:tools(brief)});
  let started=false,heard=false,inflight=false,failure,exported,writing,lastFrame,lastSlot,acceptedIndex=-1;
  let applied=false,doneAt=0,units=0,operation,queue,plan,invalid=0,duplicate=0;
  const rejectedArgs=new Set();
  const video={slots:0,masked:0,held:0};
  return new Promise((resolve,reject)=>{
    function guard(){
      signal.throwIfAborted();
      if(voice.state!=='ready'||failure)throw Error('Realtime session is no longer active');
    }
    const abort=()=>{queue?.invalidate('cancelled');voice.close('cancelled')};
    function telemetry(type,d){
      if(type==='frame'){
        video.slots++;
        if(d.held)video.held++;
        if(d.app==='Keynote')lastSlot=d;
        else {lastSlot=lastFrame=undefined;video.masked++}
      }
      note(type,d);
    }
    driver.mark=()=>lastFrame;
    async function visible(previous,index){
      const t0=performance.now();
      let slot;
      // The returned tool receipt is not evidence of a visible change.
      // Wait for a newer SCStream surface in an accepted model time unit.
      while(performance.now()-t0<5200){
        guard();
        if(!lastSlot)slot=undefined;
        if(!slot&&lastFrame?.captured>t0&&lastFrame.app==='Keynote'&&
            (lastFrame.epoch!==previous?.epoch||lastFrame.serial>previous.serial)&&lastSlot?.capture_id===lastFrame.id)
          slot={index:lastSlot.index,serial:lastFrame.serial,capture_id:lastSlot.capture_id};
        if(slot&&acceptedIndex>=slot.index&&units*10>slot.index){
          note('edit.frame',{page:index,...slot,units});return;
        }
        await delay(20);
      }
      throw Error('No verified post-edit screen frame');
    }
    function rejected(id,reason){voice.respond(id,{ok:false,reason})}
    function onCall(id,name,args){
      if(!heard||units*1000<duration+1000)return rejected(id,'请听完用户的整条语音后再调用。未执行。');
      if(inflight||writing||failure){duplicate++;return rejected(id,'已有操作在执行或已完成，重复请求未执行。')}
      if(!lastFrame||lastFrame.app!=='Keynote'||performance.now()-lastFrame.captured>650)
        return rejected(id,'Keynote 画面暂不可用');
      let pages;
      try{
        ({pages}=command(name,args));
        const match=brief?.match(/(?:^|[，。\s])(?:制作|共|需要|一共)?([1-9]|1[0-6]|[一二三四五六七八九十])\s*页(?:依次|[，。\s])/u);
        const expected=match&&(Number(match[1])||' 一二三四五六七八九十'.indexOf(match[1]));
        if(expected&&pages.length!==expected)throw Error('页数与用户要求不符，请重新提交完整文稿');
      }catch(e){
        invalid++;
        const fingerprint=sha(JSON.stringify(args));
        if(rejectedArgs.has(fingerprint)||invalid>=3){
          failure='No progress after invalid tool calls';doneAt=performance.now();
          note('stuck',{invalid});
        }
        rejectedArgs.add(fingerprint);
        return rejected(id,e.message);
      }
      writing=id;inflight=true;plan=pages;
      queue=new Receipts({driver,guard,note,task:id});
      note('plan',{id,pages:pages.length,layouts:pages.map(p=>p.layout)});
      operation=applyPages({pages,driver,guard,visible,note,queue}).then(result=>{
        exported=result;
        guard();
        voice.respond(id,{ok:true,pages:result.pages,verified:true,format:'Keynote + PPTX'});
      }).catch(e=>{
        failure??=e.message;
        note('operation.failure',{reason:failure});
        if(voice.state==='ready')rejected(id,failure);
      }).finally(()=>{inflight=false;doneAt=performance.now()});
    }
    function emit(type,d){
      note(type,d);
      if(type==='image.accepted')acceptedIndex=d.index;
      if(type==='unit.done')units=d.index+1;
      if(type==='failure')failure??=d.message;
      if(type==='tool.applied'&&d.id===writing)applied=true;
      if(type!=='ready')return;
      streamRTC({voice,pcm,start:(_mono,unix_ms)=>note('stream.start',{unix_ms}),
        onSpeech:(chunk,last)=>{
          if(!started){started=true;note('speech.start',{unix_ms:Date.now()})}
          if(meter&&voice.samples%1280===0){
            let power=0;
            for(let i=0;i<640;i+=2)power+=(chunk.readInt16LE(i)/32768)**2;
            meter({level:Math.min(1,6*Math.sqrt(power/320))});
          }
          if(last){heard=true;note('speech.end',{unix_ms:Date.now()})}
        },
        finish:n=>n>=94||(!inflight&&(doneAt?((applied&&performance.now()-doneAt>1300)||
          performance.now()-doneAt>6500):n>=Math.ceil(duration/1000)+37))
      }).catch(e=>voice.close(e.message));
    }
    async function onClose(stats){
      signal.removeEventListener('abort',abort);
      await operation;
      let reopened=false;
      if(exported&&driver.reopen&&!signal.aborted){
        try{
          note('reopen.request',{pages:plan.length});
          reopened=await driver.reopen(plan);
          note('reopen.readback',{ok:reopened,pages:plan.length});
          if(!reopened)failure??='Saved Keynote file differs from the model plan';
        }catch(error){failure??=error.message}
      }
      const ok=Boolean(exported&&applied&&!failure&&!stats.errors&&!signal.aborted);
      const state=ok?'verified':signal.aborted?'cancelled':exported?'unverified':
        queue?.confirmed?'partial':failure?.startsWith('No progress')?'stuck':'failed';
      resolve({ok,state,model,m4:false,stats,video,tool:writing,applied,exported,reopened,
        file_verified:!!exported,confirmed:queue?.confirmed||0,reconciled:queue?.reconciled||0,invalid,duplicate,
        error:ok?undefined:failure||'No verified and acknowledged export'});
    }
    const voice=new Realtime({scope:'presentation',tools:tools(brief),hz:10,
      transport:()=>new RTCTransport({binary:driver.binary,doc:driver.file,image:'keynote',note:telemetry,
        shown:f=>{lastFrame=f}}),emit,onCall,onClose});
    signal.throwIfAborted();
    signal.addEventListener('abort',abort,{once:true});
    try{voice.connect()}catch(e){signal.removeEventListener('abort',abort);reject(e)}
  });
}
module.exports={present,applyPages,wavPCM};
