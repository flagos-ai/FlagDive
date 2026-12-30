'use strict';
const {EventEmitter}=require('node:events');
const {RTCTransport}=require('./transport.cjs');

// Each Realtime gets a disposable socket. The actual SCTP stream remains
// ordered: the relay ends the preceding WS and cancels its download task
// before sending the marker for the next turn. No model runs in parallel.
class TurnLink {
  constructor({driver,note,create=options=>new RTCTransport(options)}){
    Object.assign(this,{driver,note,create});
    this.turn=0;
  }
  // Only negotiate SDP in parallel with native window creation. The local
  // peer cannot start RTP until open() explicitly releases it.
  preconnect(){
    if(this.raw||this.active||this.closed)throw Error('Media link is not idle');
    this.connect(true);
    this.warming=true;
    this.waitingAt=undefined;
    this.note('relay.preconnect',{});
  }
  connect(deferCapture){
    const raw=this.raw=this.create({
      binary:this.driver.binary,doc:this.driver.file,image:'keynote',turns:true,deferCapture,
      note:(type,data)=>{if(this.raw===raw&&!this.rotating&&!this.closed)this.active?.note(type,data)},
      shown:f=>{if(this.raw===raw&&!this.rotating&&!this.closed)this.active?.shown(f)}
    });
    raw.on('message',bytes=>{
      if(this.raw!==raw||this.closed)return;
      try{this.receive(bytes)}catch(error){this.fail(error)}
    });
    raw.on('error',error=>{if(this.raw===raw)this.fail(error)});
    raw.on('close',()=>{if(this.raw===raw)this.fail(Error('Media link ended'))});
  }
  open({shown,note,gen}){
    if(this.active||this.closed)throw Error('Media link is not idle');
    if(this.warming){
      if(!this.driver.windowId)throw Error('Unverified capture target');
      // The receiver's handshake is time limited. An expired attempt has
      // never carried user data; discard it before starting a fresh link.
      if(this.failure||performance.now()-this.waitingAt>5400){
        this.note('relay.expired',{gen});
        this.disconnect();
      }
    }
    const link=this;
    const socket=Object.assign(new EventEmitter(),{shown,note,gen,readyState:0});
    this.active=socket;
    const owned=()=>this.active===socket&&!this.rotating&&!this.closed;
    Object.defineProperties(socket,{
      bufferedAmount:{get:()=>owned()?link.raw.bufferedAmount:0},
      start:{get:()=>link.raw.start,set:v=>{if(owned())link.raw.start=v}}
    });
    socket.send=line=>{
      if(!owned()||socket.readyState!==1)throw Error('Turn no longer active');
      this.raw.send(line);
    };
    socket.terminate=()=>{
      socket.readyState=3;
      if(this.active===socket)this.close();
    };
    socket.close=()=>{
      socket.terminate();
      queueMicrotask(()=>socket.emit('close'));
    };
    if(!this.raw)this.connect(false);
    if(this.warming){
      this.warming=false;
      this.raw.send('{"type":"rtc.activate"}');
      this.note('relay.activated',{gen});
    }
    queueMicrotask(()=>{
      if(this.active!==socket)return;
      if(this.failure)return this.fail(this.failure);
      if(this.created){const bytes=this.created;this.created=null;this.receive(bytes)}
    });
    return socket;
  }
  receive(bytes){
    const event=JSON.parse(bytes);
    if(event.type==='rtc.waiting'){
      this.waitingAt=performance.now();
      this.note('relay.prepared',{});
      return;
    }
    if(event.type==='rtc.turn'){
      if(event.turn!==this.turn||(!this.rotating&&this.supported))
        throw Error('Unexpected media turn');
      this.supported=true;
      this.rotating=false;
      this.raw.sent.clear();
      this.note('relay.ready',{turn:this.turn});
      return;
    }
    if(this.rotating)return; // Earlier ordered WS events, never re-tag them.
    if(!this.active){
      if(event.type!=='session.created'||this.created)throw Error('Unexpected idle event');
      this.created=bytes;
      return;
    }
    if(event.type==='session.created')this.active.readyState=1;
    this.active.emit('message',bytes,false);
  }
  retire(gen){
    const old=this.active;
    if(!old||old.gen!==gen)return;
    this.active=null;
    old.readyState=3;
    this.created=null;
    if(!this.supported||this.rotating||this.turn>=5||this.failure){
      this.disconnect();
      this.note('relay.reconnect',{gen});
      return;
    }
    this.rotating=true;
    this.turn++;
    this.note('relay.rotate',{turn:this.turn});
    try{this.raw.send(JSON.stringify({type:'rtc.rotate',turn:this.turn}))}
    catch{this.disconnect()}
  }
  fail(error){
    if(this.closed)return;
    this.failure=error;
    this.active?.emit('error',error);
  }
  disconnect(){
    const raw=this.raw;
    this.warming=false;this.raw=null;this.supported=false;this.rotating=false;this.turn=0;
    this.created=null;this.failure=null;
    raw?.terminate();
  }
  close(){
    this.closed=true;this.active=null;
    this.disconnect();
  }
}
module.exports={TurnLink};
