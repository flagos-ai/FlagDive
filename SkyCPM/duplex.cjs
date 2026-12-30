'use strict';
// fl-duplex/1 socket, shared by streaming microphone and the real-time WAV tests.
// This module has no microphone, disk log, or desktop action privileges of its own.
const {WebSocket}=require('ws');
const {gateway}=require('./gateway.cjs');
const delegate = {
  name:'delegate_task',
  description:'用户要求操作电脑时，听完完整请求后，调用一次此工具，把整个任务委派给能看到同一屏幕并操作电脑的助手。逐项保留目标应用、操作限制、字母、数字、格式和保存要求。不要虚构执行结果。',
  parameters:{type:'object',properties:{message:{type:'string',description:'完整、准确、可独立执行的中文桌面任务，包含用户的所有要求。'}},required:['message']}
};
const callID = e => e.id ?? e.tool_call_id ?? e.call_id;
function audible(buf) {
  for (let i=0;i+1<buf.length;i+=2) if(Math.abs(buf.readInt16LE(i))>=256) return true;
  return false;
}
class Duplex {
  constructor({emit, audio, onCall, onCancel, onClose, url, tools=true, mode='audio'}) {
    if(!['audio','omni'].includes(mode))throw Error('mode');
    Object.assign(this,{emit,audio,onCall,onCancel,onClose,url,tools,mode});
    // A video session only advertises the tools explicitly supplied by its caller.
    this.schema=Array.isArray(tools)?tools:(tools&&mode==='audio'?[delegate]:[]);
    this.names=new Map();this.frames=0;this.visual=0;
    this.ids=new Map();
    this.state='idle'; this.samples=0; this.epoch=-1; this.turn=-1;
    this.misses=0; this.stale=0; this.drops=0; this.gaps=0; this.packets=0;
    this.units=0; this.received=0; this.playingUntil=0;
  }
  connect(){
    if(this.state!=='idle') throw Error('session already started');
    this.state='opening';
    this.start=performance.now();
    const ws=this.ws=new WebSocket(this.url||'ws://'+gateway()+':51275/v1/duplex',{perMessageDeflate:false,handshakeTimeout:8000,maxPayload:2097152,followRedirects:false});
    this.arm(18000);
    ws.on('open',()=>this.post({type:'session.start',protocol:'fl-duplex/1',input_mode:this.mode,tools:this.schema}));
    ws.on('message',(b,binary)=>{
      try{ if(binary)this.output(b); else this.event(JSON.parse(b)); }
      catch{ this.fail('双工服务返回了无法处理的数据'); }
    });
    ws.on('close',()=>this.closed(this.state==='done'?null:'双工服务断开'));
    ws.on('error',()=>this.fail('无法连接内网语音服务，请检查网络或会话占用'));
  }
  arm(ms){clearTimeout(this.timer);this.timer=setTimeout(()=>this.fail('语音服务超时'),ms)}
  post(x){if(this.ws?.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify(x))}
  picture(rgb,w,h){
    if(this.mode!=='omni'||this.state!=='ready'||this.samples!==16000*this.frames)throw Error('video timing');
    if(!Buffer.isBuffer(rgb)||!Number.isInteger(w)||!Number.isInteger(h)||w*h>921600||
       Math.min(w,h)<1||Math.max(w,h)>1280||Math.max(w,h)>8*Math.min(w,h)||rgb.length!==w*h*3)throw Error('RGB8');
    if(this.ws.bufferedAmount>64000)throw Error('previous image has not drained');
    const packet=Buffer.allocUnsafe(16+rgb.length);
    packet.write('RGB8');packet.writeBigUInt64BE(BigInt(this.samples),4);
    packet.writeUInt16BE(w,12);packet.writeUInt16BE(h,14);rgb.copy(packet,16);
    const index=this.frames++,start=performance.now();
    this.ws.send(packet,{binary:true},err=>{
      if(err&&this.state==='ready')this.fail('画面发送失败');
      else if(!err)this.emit('frame.flushed',{index,elapsed_ms:Math.round(performance.now()-start)});
    });
  }
  input(b){
    if(this.state!=='ready')return false;
    if(!Buffer.isBuffer(b)||b.length>640||!b.length||b.length%2)throw Error('16k mono PCM16 required');
    if(this.mode==='omni'&&this.samples+b.length/2>16000*this.frames)throw Error('missing video');
    if(this.ws.bufferedAmount>(this.mode==='omni'?2830000:64000)){this.fail('上行积压，已断开');return false}
    const frame=Buffer.allocUnsafe(8+b.length);
    frame.writeBigUInt64BE(BigInt(this.samples));b.copy(frame,8);
    this.ws.send(frame,{binary:true});this.samples+=b.length/2;return true;
  }
  respond(id,result){
    if(this.state!=='ready'||this.ids.get(id)!=='waiting')return false;
    this.ids.set(id,'sent');
    this.post({type:'tool_result',id,name:this.names.get(id),result});
    this.emit('tool_result',{id,result});return true;
  }
  interrupt(reason){
    if(this.playingUntil || this.lastSpoke){
      this.emit('interrupt',{reason,remaining_ms:Math.max(0,Math.round(this.playingUntil-performance.now()))});
      this.playingUntil=0;this.lastSpoke=false;this.blocked=[this.epoch,this.turn];
    }
  }
  select(epoch,turn){
    if(!Number.isSafeInteger(epoch)||!Number.isSafeInteger(turn))return false;
    if(epoch<this.epoch || (epoch===this.epoch && turn<this.turn))return false;
    if(this.blocked && this.blocked[0]===epoch && this.blocked[1]===turn)return false;
    if(epoch!==this.epoch||turn!==this.turn){
      if(epoch!==this.epoch && this.epoch>=0 && (this.lastSpoke||this.playingUntil>performance.now()))this.interrupt('epoch');
      this.epoch=epoch;this.turn=turn;this.expected=null;
    }
    return true;
  }
  output(b){
    if(!['ready','draining'].includes(this.state)||b.length<=24||(b.length%2)||b.length>96024)throw Error('audio frame');
    const offset=Number(b.readBigUInt64BE(8)), turn=b.readUInt32BE(16),epoch=b.readUInt32BE(20);
    if(this.suppress){this.suppressed=(this.suppressed||0)+1;return}
    if(!this.select(epoch,turn)||(this.expected!=null&&offset<this.expected)){this.drops++;return}
    if(this.expected!=null&&offset!==this.expected)this.gaps++;
    const pcm=b.subarray(24),samples=pcm.length/2;
    this.expected=offset+samples;this.packets++;this.received+=samples;this.lastSpoke=true;
    this.playingUntil=Math.max(performance.now(),this.playingUntil)+samples/24;
    this.emit('audio',{samples,nonquiet:audible(pcm),turn,epoch,offset});
    this.audio(pcm);
  }
  event(e){
    if(this.state==='closed')return;
    const type=e.type;
    if(type==='error'||type==='session.error'){this.fail('服务拒绝会话或输入 '+String(e.kind||'').slice(0,48));return}
    if(this.state==='opening'){
      if(type!=='session.ready'||e.protocol!=='fl-duplex/1'||e.native_full_duplex!==true||e.frame_ms!==20||
        e.input_hz!==16000||e.output_hz!==24000||e.pcm!=='s16le'||e.unit_samples!==16000||(e.input_mode && e.input_mode!==this.mode)||
        (this.mode==='omni'&&(e.video_hz!==1||e.video_format!=='RGB8'||e.input_mode!=='omni'))){
        this.fail('服务协议或音频格式不匹配');return;
      }
      this.state='ready';this.arm(14000);
      this.emit('ready',{checkpoint_version:e.checkpoint_version,mode:this.mode,video_hz:this.mode==='omni'?e.video_hz:0,
        handshake_ms:Math.round(performance.now()-this.start)});return;
    }
    if(this.state==='ready')this.arm(14000);
    if(type==='unit'){
      this.units++;if(e.miss)this.misses++;
      if(this.mode==='omni'){
        if(e.visual_grid?.length===2&&e.visual_grid.every(x=>x>0)&&!e.stale&&!e.miss)this.visual++;
        this.emit('vision',{index:e.index,grid:e.visual_grid,input_sample:e.input_sample,backlog:e.backlog,
          listen:e.listen,miss:e.miss,stale:e.stale});
      }
      if(e.stale){this.stale++;return}
      if(e.interrupted)this.interrupt('unit.interrupted');
      if(!this.suppress && !e.listen && typeof e.text==='string' && e.text && this.select(e.epoch,e.turn)){
        this.lastSpoke=true;
        this.emit('text',{text:e.text.slice(0,600),turn:e.turn,epoch:e.epoch});
      }
      if(e.miss)this.emit('unit.miss',{index:e.index});
    }else if(type==='speech.confirmed'||type==='speech.start'||type==='speech.end'){
      if(type==='speech.confirmed'&&(this.lastSpoke||this.playingUntil>performance.now())){
        // An interrupted sentence can trail into the next epoch. Let the
        // person finish their interjection before playing anything else.
        this.suppress=true;
        this.interrupt(type);
      }
      if(type==='speech.end')this.suppress=false;
      this.emit(type,{input_sample:e.input_sample});
    }else if(type==='audio.done'){
      if((e.turn==null||e.turn===this.turn)&&(e.epoch==null||e.epoch===this.epoch)){
        this.lastSpoke=false;
        if(this.playingUntil<=performance.now())this.playingUntil=0;
        this.emit('audio.done',{turn:this.turn});
      }
    }else if(type==='tool_call'){
      const id=callID(e),args=e.arguments;
      if(typeof id!=='string'||!id||id.length>240||this.ids.has(id)||this.state!=='ready'||!this.schema.some(t=>t.name===e.name)){
        this.fail('收到失效或重复的工具请求');return;
      }
      this.ids.set(id,'waiting');
      this.names.set(id,e.name);
      if(this.suppress){this.respond(id,{ok:false,executed:false,reason:'interrupted'});return}
      if(Array.isArray(this.tools)){
        if(!args||typeof args!=='object'||Array.isArray(args)||JSON.stringify(args).length>512){
          this.respond(id,{ok:false,reason:'invalid_arguments'});return;
        }
        this.emit('tool_call',{id,name:e.name,args,input_sample:e.input_sample});
        this.onCall(id,e.name,args);return;
      }
      if(!args||Object.keys(args).length!==1||typeof args.message!=='string'||!args.message.trim()||args.message.length>500){
        this.respond(id,{ok:false,reason:'invalid_arguments'});return;
      }
      this.emit('tool_call',{id,name:e.name,message:args.message});
      this.onCall(id,args.message);
    }else if(['tool.received','tool.applied','tool.cancelled','tool.invalid'].includes(type)){
      const id=callID(e);
      if(this.ids.has(id)){
        this.ids.set(id,type);
        if(type==='tool.cancelled'||type==='tool.invalid')this.onCancel(id);
      }
      this.emit(type,{id});
    }else if(type==='session.done'){
      const unapplied=e.unapplied?.length||0;
      this.emit(type,{samples:e.samples,unapplied});
      if(this.state!=='draining'||this.samples!==e.samples||unapplied){this.fail('会话结束时样本数或工具回填未对齐');return}
      this.state='done';clearTimeout(this.timer);this.ws.close(1000);
    }else if(type==='playback.underrun')this.emit(type,{});
  }
  end(){
    if(this.state!=='ready')return;
    for(const [id,s] of this.ids)if(s==='waiting')this.respond(id,{ok:false,reason:'stopped'});
    this.state='draining';this.post({type:'input.end',samples:this.samples});this.arm(13000);
  }
  close(){
    if(this.state==='closed')return;
    this.closed(null);this.ws?.terminate();
  }
  fail(message){this.closed(message);this.ws?.terminate()}
  closed(error){
    if(this.state==='closed')return;
    clearTimeout(this.timer);this.state='closed';
    if(error)this.emit('failure',{message:error});
    this.onClose({misses:this.misses,stale:this.stale,gaps:this.gaps,drops:this.drops,units:this.units,frames:this.frames,visual:this.visual,
      suppressed:this.suppressed||0,total_samples:this.samples,output_samples:this.received,errors:error?1:0});
  }
}
module.exports={Duplex,WebSocket,delegate,audible};
