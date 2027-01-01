'use strict';
const {EventEmitter}=require('node:events');
const {spawn}=require('node:child_process');
const {gateway,setting}=require('../gateway.cjs');
const {createInterface}=require('node:readline');
const {homedir}=require('node:os');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');

// The Realtime client still validates all native session, tool and drain
// events. This adapter routes just the RTC telemetry to the local bench.
class RTCTransport extends EventEmitter {
  constructor({binary,doc,image,table,note,shown,observed,test=false,turns=false,shortUnits=false,omni=false,overlap=false,native76=false,deferCapture=false,arena=false}){
    super();
    this.readyState=0;
    this.size=arena?{width:1280,height:800}:{width:980,height:752};
    this.frames=new Map();
    this.sent=new Map();
    Object.assign(this,{note,shown,observed,omni,arena});
    const env=path.join(homedir(),'Library/Caches/FlagDive/rtc-venv/bin/python');
    const legacy=path.join(homedir(),'Library/Caches/SkyCPM/rtc-venv/bin/python');
    const {existsSync}=require('node:fs');
    const python=setting('RTC_PYTHON')||(existsSync(env)||!existsSync(legacy)?env:legacy);
    const argv=['-Bu',path.join(__dirname,'peer.py'),'--send','--host',gateway()];
    if(arena)argv.push('--arena');
    if(native76)argv.push('--native76');
    if(omni)argv.push('--omni');
    if(overlap)argv.push('--overlap');
    if(shortUnits)argv.push('--short-units');
    if(table)argv.push('--table');
    if(test)argv.push('--test');
    if(turns)argv.push('--turns');
    if(deferCapture)argv.push('--defer-capture');
    const child=this.child=spawn(python,[...argv,'--',binary,doc,image],{stdio:['pipe','pipe','inherit']});
    const fail=()=>{if(this.readyState<2)this.emit('error',Error('RTC process unavailable'))};
    child.stdin.on('error',fail);
    child.once('error',fail);
    const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
    lines.on('line',line=>{
      if(this.readyState>=2)return;
      try{this.handle(JSON.parse(line),line)}
      catch(e){this.emit('error',e)}
    });
    child.once('close',()=>{this.readyState=3;clearTimeout(this.timer);this.emit('close')});
  }
  handle({type,...d},line){
    if(type==='rtc.failure')throw Error('RTC '+d.reason);
    if(type==='rtc.capture'){
      const f={...d,rtc:true,captured:performance.now()};
      if(this.arena){
        this.lastCapture=f;
        if(d.capture_ms>=300)this.fence(d.id,'capture',d.capture_ms);
      }
      this.frames.set(d.id,f);
      // Only metadata (never pixels). A cold Vision request may complete
      // several seconds later. Keep the source reference until session end.
      // The monotonic clock doesn't reset when the audio pre-roll starts.
      this.note('capture',{...d,mono_ms:Math.round(f.captured)});
    }else if(type==='rtc.vision'){
      if(this.frames.get(d.id)?.app!=='Preview')throw Error('unverified Vision input');
      this.note('rtc.vision',{id:d.id,cells:d.cells.length});
      this.observed(d);
    }else if(this.arena&&type==='rtc.gap'){
      if(!this.sent.has(d.index)||!Number.isInteger(d.last)||!this.frames.has(d.last))
        throw Error('invalid RTC gap');
      this.fence(d.last,'receiver',d.rx_age_ms);
    }else if(type==='rtc.slot'){
      const f=this.frames.get(d.capture_id),sent=this.sent.get(d.index);
      const now=performance.now();
      const age=now-f?.captured;
      if(!f||!sent||sent.t_ms!==d.t_ms||age>(this.lagging?2200:650)||d.rx_age_ms>380)throw Error('late RTC frame');
      this.sent.delete(d.index);
      if(this.lagging&&this.sent.size<=1&&!d.held&&age<300&&now-sent.at<300&&f.app!=='Mask'&&
        (!this.arena||f.id>(this.fencedThrough??-1))){
        this.lagging=false;
        this.note('rtc.caught_up',{index:d.index});
      }
      this.note('frame',{...d,app:f.app,...this.size,skew_ms:sent.skew,
          ...(this.lagging?{retired:true}:{}),
          age_ms:Math.round(now-f.captured),slot_rtt_ms:Math.round(now-sent.at)});
      if(!this.lagging&&f.app!=='Mask')this.shown(f,d.index);
    }else if(type==='rtc.negotiated'||type==='rtc.rtp'){
      this.note(type,d);
    }else{
      if(type==='session.created')this.readyState=1;
      this.emit('message',Buffer.from(line),false);
    }
  }
  fence(id,source,age_ms){
    this.lagging=true;
    if(id<=(this.fencedThrough??-1))return;
    this.fencedThrough=id;
    this.note('rtc.gap',{source,id,age_ms:Math.round(age_ms)});
  }
  get bufferedAmount(){return this.child.stdin.writableLength}
  send(line){
    const e=JSON.parse(line);
    if(e.type==='rtc.sample'){
      const at=performance.now(),skew=Math.round(at-this.start-e.t_ms);
      if(this.arena&&this.lastCapture&&at-this.lastCapture.captured>=300)
        this.fence(this.lastCapture.id,'sender',at-this.lastCapture.captured);
      const late=skew>350,full=this.sent.size>(this.omni?8:4);
      if(late||full){
        const oldest=this.sent.values().next().value;
        this.note('rtc.stall',{index:e.index,skew_ms:skew,outstanding:this.sent.size,
          oldest_ms:oldest?Math.round(at-oldest.at):0,late,full});
        throw Error('RTC pacing stalled');
      }
      // Allow bounded jitter on the return channel while keeping the PCM
      // and RTP clocks running. Delayed acknowledgments never unlock input.
      if(this.sent.size>4&&!this.lagging){
        this.lagging=true;
        this.note('rtc.backpressure',{index:e.index,outstanding:this.sent.size});
      }
      this.sent.set(e.index,{at,skew,t_ms:e.t_ms});
    }
    this.child.stdin.write(line+'\n');
  }
  close(){
    if(this.readyState>=2)return;
    this.readyState=2;
    this.child.stdin.end();
    this.timer=setTimeout(()=>this.child.kill(),4000);
    this.timer.unref();
  }
  terminate(){this.close()}
}

// Recorded FC input only. Capture and RTP continue while the server finishes
// the unit. A result must be *sent*, not applied: the next unit consumes it.
async function waitForUnit(voice,n){
  const since=performance.now();
  while(voice.state==='ready'&&(voice.units<n||[...voice.calls.values()].includes('waiting'))){
    if(performance.now()-since>8000)throw Error('FC unit timeout');
    await delay(5);
  }
  if(voice.state==='ready'&&voice.units!==n)throw Error('FC unit mismatch');
}

// Keep PCM on a 20 ms clock within a unit. Never catch up by bursting
// buffered frames after a barrier. Live input keeps the continuous clock.
async function streamRTC({voice,pcm,start,finish,onSpeech,onSilence,lockstep=false,terminalPending}){
  let t0=voice.ws.start=performance.now();
  start(t0,Date.now());
  for(let i=0;voice.state==='ready';i++){
    if(i%50===0){
      // Once the server accepts the final result, let the last complete
      // unit consume it before allocating another second of silence. If
      // that unit missed the receipt, finish() still requires another unit.
      if(i&&(lockstep||terminalPending?.())){
        await waitForUnit(voice,i/50);
        if(voice.state!=='ready')return;
        const pause=Math.max(0,performance.now()-t0-i*20);
        t0=voice.ws.start=t0+pause;
        voice.emit(lockstep?'fc.boundary':'fc.terminal',{unit:i/50-1,pause_ms:Math.round(pause),accepted:voice.accepted});
      }
      if(finish(i/50))break;
    }
    const left=t0+i*20-performance.now();
    if(left>0)await delay(left);
    if(voice.state!=='ready')return;
    if(i%(50/voice.hz)===0){
      // A full return window must drain before another slot is admitted.
      // Only recorded Omni can pause PCM. RTP capture stays live. Restart
      // on the latest frame without skipping PCM or bursting old slots.
      if(voice.omni&&voice.ws.sent.size>=9){
        const since=performance.now();
        while(voice.state==='ready'&&voice.ws.sent.size>1){
          if(performance.now()-since>=1000)throw Error('RTC recovery timeout');
          await delay(10);
        }
        if(voice.state!=='ready')return;
        const pause=performance.now()-since;
        t0=voice.ws.start=t0+pause;
        voice.emit('rtc.pacing_resumed',{index:voice.frames,pause_ms:Math.round(pause)});
      }
      voice.sample();
    }
    const buf=Buffer.alloc(640),pos=(i-50)*640;
    if(pos>=0&&pos<pcm.length)pcm.copy(buf,0,pos,pos+640);
    if(pos>=pcm.length)onSilence?.(buf,(pos-pcm.length)/32);
    if(!voice.input(buf))return;
    if(pos>=0&&pos<pcm.length)onSpeech?.(buf,pos+640>=pcm.length);
  }
  await delay(Math.max(0,t0+voice.samples/16-performance.now()));
  voice.end();
}
module.exports={RTCTransport,streamRTC,waitForUnit};
